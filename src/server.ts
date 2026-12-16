import fastifyStatic from "@fastify/static";
import fastifySwagger from "@fastify/swagger";
import Fastify, { type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { closeSync, constants, fchmodSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { loadConfig, type AppConfig } from "./config.js";
import { PixMockDb } from "./db.js";
import { ApiError } from "./errors.js";
import { RateLimiter } from "./rateLimit.js";
import { registerSecurityHeaders } from "./securityHeaders.js";
import { apiRoutes, createContext } from "./routes/api.js";
import { WebhookDispatcher } from "./services/dispatcher.js";

export interface BuildAppOptions {
  config?: AppConfig;
  /** Banco em memória quando true (testes); senão usa config.dbPath. */
  inMemoryDb?: boolean;
  fetchImpl?: typeof fetch;
  /** Lookup DNS injetável do dispatcher (testes anti-SSRF). */
  dnsLookup?: import("./ssrf.js").DnsLookupFn;
  /** Desativa o rate limit (testes de API que fazem muitas chamadas). */
  disableRateLimit?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  config: AppConfig;
  db: PixMockDb;
  dispatcher: WebhookDispatcher;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

export function buildApp(options: BuildAppOptions = {}): BuiltApp {
  const config = options.config ?? loadConfig();
  const db = new PixMockDb(options.inMemoryDb ? ":memory:" : config.dbPath);
  const dispatcher = new WebhookDispatcher({
    db,
    secret: config.webhookSecret,
    retryDelaysMs: config.webhookRetryDelaysMs,
    fetchImpl: options.fetchImpl,
    lookup: options.dnsLookup,
    ssrfPolicy: { allowlist: config.webhookAllowlist, strict: config.webhookStrictSsrf },
  });
  const ctx = createContext(config, db, dispatcher);
  // Entregas pending de um boot anterior retomam (restart não perde webhook).
  dispatcher.resumePending();

  // Limite de payload + timeouts (DoS por payload gigante / conexão lenta).
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, connectionTimeout: 30_000, requestTimeout: 30_000 }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerSecurityHeaders(app);

  // OpenAPI 3.1 gerado a partir dos esquemas Zod das rotas.
  void app.register(fastifySwagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "pix-mock",
        version: "1.0.0",
        description:
          "Mock local de Pix: cobrança, BR Code, webhook assinado com retry e DLQ. Simulação — pagamento real exige um PSP.",
      },
      servers: [{ url: `http://localhost:${config.port}`, description: "Local" }],
      components: {
        securitySchemes: {
          apiKey: {
            type: "apiKey",
            name: "X-Api-Key",
            in: "header",
            description: "Chave de API do mock (gerada no primeiro boot ou via PIX_MOCK_API_KEY).",
          },
        },
      },
      security: [{ apiKey: [] }],
    },
    transform: jsonSchemaTransform,
  });

  // Painel web mínimo (estático, sem build).
  void app.register(fastifyStatic, {
    root: join(__dirname, "panel"),
    prefix: "/panel/",
    decorateReply: false,
  });

  app.get("/", async (_request, reply) => reply.redirect("/panel/"));

  app.get("/openapi.json", async () => app.swagger());

  // ---- rate limit (antes da autenticação: limita até o flood sem chave) ----
  // Geral: 300 req/min por IP em tudo sob /v1 (exceto /health). Criação de
  // cobrança: limite próprio e mais restrito (configurável; padrão 60/min
  // por chave). 429 sempre com `Retry-After`.
  // O limite geral é indexado pelo IP — nunca pela X-Api-Key apresentada:
  // girar chaves falsas burlava o limite (cada chave ganhava um balde
  // novo e tudo virava 401 sem 429). Achado do teste adversário (A21).
  const generalLimiter = options.disableRateLimit ? null : new RateLimiter(300, 60_000);
  const chargeLimiter = options.disableRateLimit
    ? null
    : new RateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/v1/")) return;
    if (request.url === "/v1/health" || request.url.startsWith("/v1/health?")) return;
    if (!generalLimiter && !chargeLimiter) return;
    const key = request.ip;
    if (generalLimiter) {
      const retryAfter = generalLimiter.check(key);
      if (retryAfter > 0) {
        return reply
          .header("Retry-After", String(retryAfter))
          .code(429)
          .send({ error: "rate_limited", message: "Limite de requisições por minuto atingido", statusCode: 429 });
      }
    }
    if (chargeLimiter && request.method === "POST" && request.url === "/v1/charges") {
      const retryAfter = chargeLimiter.check(key);
      if (retryAfter > 0) {
        return reply
          .header("Retry-After", String(retryAfter))
          .code(429)
          .send({ error: "rate_limited", message: "Limite de 60 cobranças por minuto atingido", statusCode: 429 });
      }
    }
  });

  // ---- autenticação: X-Api-Key em tudo sob /v1 (exceto /health) -----------
  app.addHook("onRequest", async (request, _reply) => {
    if (!request.url.startsWith("/v1/")) return;
    if (request.url === "/v1/health" || request.url.startsWith("/v1/health?")) return;
    const apiKey = request.headers["x-api-key"];
    const presented = typeof apiKey === "string" ? Buffer.from(apiKey) : Buffer.alloc(0);
    const expected = Buffer.from(config.apiKey);
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      throw ApiError.unauthorized();
    }
  });

  // ---- erros -----------------------------------------------------------------
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        statusCode: error.statusCode,
      });
    }
    // Corpo JSON inválido (inclui `__proto__`, rejeitado pelo parser seguro
    // do Fastify antes de chegar à rota): erro do cliente, não interno.
    if ((error as { code?: string }).code === "FST_ERR_CTP_INVALID_JSON_BODY") {
      return reply.code(400).send({
        error: "validation_error",
        message: "Corpo JSON inválido",
        statusCode: 400,
      });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((v) => v.message).join("; ");
      return reply.code(400).send({
        error: "validation_error",
        message: `Entrada inválida: ${details}`,
        statusCode: 400,
      });
    }
    requestLogError(error);
    const maybe = error as { statusCode?: unknown };
    const statusCode =
      typeof maybe.statusCode === "number" && maybe.statusCode >= 400 ? maybe.statusCode : 500;
    return reply.code(statusCode).send({
      error: "internal_error",
      message: "Erro interno do servidor",
      statusCode,
    });
  });

  void app.register(apiRoutes, { ctx });

  app.addHook("onClose", async () => {
    dispatcher.close();
    db.close();
  });

  return { app, config, db, dispatcher };
}

function requestLogError(error: unknown): void {
  // Log só com metadados — nunca o corpo de requisições/webhooks.
  console.error(
    `[pix-mock] erro interno: ${error instanceof Error ? error.message : String(error)}`,
  );
}

async function main(): Promise<void> {
  const { app, config } = buildApp();
  await app.listen({ host: config.host, port: config.port });
  console.info(`[pix-mock] ouvindo em http://${config.host}:${config.port}`);
  console.info("[pix-mock] painel: /panel/ | OpenAPI: /openapi.json | saúde: /health");
  if (config.apiKeyGenerated) {
    // A chave gerada NUNCA vai para o log (A11): vai para um arquivo 0600
    // ao lado do banco; o log só diz onde ela está.
    const keyDir = config.dbPath === ":memory:" ? "./data" : dirname(config.dbPath);
    mkdirSync(keyDir, { recursive: true });
    const keyPath = join(keyDir, "api-key.txt");
    // Sem seguir symlink e com 0600 garantido mesmo se o arquivo já
    // existia com modo largo (A6).
    // O_NOFOLLOW: symlink no caminho faz o open falhar (ELOOP), sem
    // janela check-then-use; fchmod no fd garante 0600 mesmo se o
    // arquivo já existia com modo largo.
    const fd = openSync(
      keyPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      fchmodSync(fd, 0o600);
      writeFileSync(fd, `${config.apiKey}\n`);
    } finally {
      closeSync(fd);
    }
    console.info(
      `[pix-mock] X-Api-Key gerada neste boot e gravada em ${keyPath} (modo 0600). Defina PIX_MOCK_API_KEY para fixá-la.`,
    );
  }
  if (config.webhookSecretGenerated) {
    console.info("[pix-mock] Segredo de webhook gerado neste boot (PIX_MOCK_WEBHOOK_SECRET).");
  }
  console.info(`[pix-mock] seed: ${config.seed} | banco: ${config.dbPath}`);
  console.info(
    "[pix-mock] AVISO: isto é um MOCK. Nenhum Pix real é processado aqui; pagamento real exige um PSP.",
  );
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (import.meta.url.endsWith(process.argv[1]) || process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.js"));
if (isDirectRun) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
