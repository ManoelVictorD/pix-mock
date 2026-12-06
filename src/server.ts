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
import { loadConfig, type AppConfig } from "./config.js";
import { PixMockDb } from "./db.js";
import { ApiError } from "./errors.js";
import { apiRoutes, createContext } from "./routes/api.js";
import { WebhookDispatcher } from "./services/dispatcher.js";

export interface BuildAppOptions {
  config?: AppConfig;
  /** Banco em memória quando true (testes); senão usa config.dbPath. */
  inMemoryDb?: boolean;
  fetchImpl?: typeof fetch;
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

/** Rate limit simples em memória (janela fixa por chave de API). */
function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; windowStart: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now - entry.windowStart >= windowMs) {
      hits.set(key, { count: 1, windowStart: now });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
}

export function buildApp(options: BuildAppOptions = {}): BuiltApp {
  const config = options.config ?? loadConfig();
  const db = new PixMockDb(options.inMemoryDb ? ":memory:" : config.dbPath);
  const dispatcher = new WebhookDispatcher({
    db,
    secret: config.webhookSecret,
    retryDelaysMs: config.webhookRetryDelaysMs,
    fetchImpl: options.fetchImpl,
  });
  const ctx = createContext(config, db, dispatcher);

  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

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

  // ---- autenticação: X-Api-Key em tudo sob /v1 (exceto /health) -----------
  app.addHook("onRequest", async (request, _reply) => {
    if (!request.url.startsWith("/v1/")) return;
    if (request.url === "/v1/health" || request.url.startsWith("/v1/health?")) return;
    const apiKey = request.headers["x-api-key"];
    if (typeof apiKey !== "string" || apiKey !== config.apiKey) {
      throw ApiError.unauthorized();
    }
  });

  // ---- rate limit: POST /v1/charges, 60/min por chave -----------------------
  const allowCharge = options.disableRateLimit
    ? () => true
    : createRateLimiter(config.rateLimitMax, config.rateLimitWindowMs);
  app.addHook("onRequest", async (request, _reply) => {
    if (request.method !== "POST" || request.url !== "/v1/charges") return;
    const key = String(request.headers["x-api-key"] ?? "anonymous");
    if (!allowCharge(key)) {
      throw new ApiError(429, "rate_limited", "Limite de 60 cobranças por minuto atingido");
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
    console.info(
      `[pix-mock] X-Api-Key gerada neste boot (guarde-a; não será mostrada de novo): ${config.apiKey}`,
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
