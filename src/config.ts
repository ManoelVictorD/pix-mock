import { randomBytes } from "node:crypto";
import { parseWebhookAllowlist } from "./ssrf.js";

/**
 * Configuração por variáveis de ambiente. Falha fechada: nada obrigatório
 * impede o boot em dev — chave de API e segredo de webhook são gerados no
 * primeiro boot e gravados em arquivo 0600 (data/api-key.txt), nunca
 * impressos no log. Chave/segredo fixados manualmente precisam ter ao menos
 * 16 caracteres (B1). Em produção, fixe PIX_MOCK_API_KEY e
 * PIX_MOCK_WEBHOOK_SECRET no ambiente.
 */
export interface AppConfig {
  port: number;
  host: string;
  apiKey: string;
  apiKeyGenerated: boolean;
  webhookSecret: string;
  webhookSecretGenerated: boolean;
  seed: string;
  dbPath: string;
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  /** Delays de retry do webhook em ms (padrão: 1000, 5000, 25000). */
  webhookRetryDelaysMs: number[];
  /** Rate limit do POST /v1/charges: requisições por janela. */
  rateLimitMax: number;
  rateLimitWindowMs: number;
  /** Allowlist de destinos de webhook (vazia = qualquer destino não-reservado). */
  webhookAllowlist: string[];
  /** Modo estrito anti-SSRF: bloqueia loopback/RFC1918 salvo allowlist. */
  webhookStrictSsrf: boolean;
}

function parseIntEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  max = 1_000_000_000,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  // Estrito: "3000abc" ou "3.5" não viram número em silêncio (A10).
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Variável ${name} inválida: "${raw}" (esperado inteiro positivo)`);
  }
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > max) {
    throw new Error(`Variável ${name} fora da faixa permitida: "${raw}"`);
  }
  return parsed;
}

function parseDelaysEnv(raw: string | undefined, fallback: number[]): number[] {
  if (!raw) return fallback;
  const delays = raw.split(",").map((part) => Number(part.trim()));
  if (
    delays.length > 10 ||
    delays.some((d) => !Number.isSafeInteger(d) || d < 0 || d > 3_600_000)
  ) {
    throw new Error(`PIX_MOCK_WEBHOOK_RETRY_DELAYS_MS inválido: "${raw}"`);
  }
  return delays;
}

function parseBoolEnv(env: NodeJS.ProcessEnv, name: string): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "" || raw === "0" || raw === "false") return false;
  if (raw === "1" || raw === "true") return true;
  throw new Error(`Variável ${name} inválida: "${env[name]}" (esperado 1/true ou 0/false)`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiKeyFromEnv = env.PIX_MOCK_API_KEY?.trim();
  const secretFromEnv = env.PIX_MOCK_WEBHOOK_SECRET?.trim();
  if (apiKeyFromEnv !== undefined && apiKeyFromEnv.length < 16) {
    throw new Error("PIX_MOCK_API_KEY deve ter ao menos 16 caracteres");
  }
  if (secretFromEnv !== undefined && secretFromEnv.length < 16) {
    throw new Error("PIX_MOCK_WEBHOOK_SECRET deve ter ao menos 16 caracteres");
  }
  const apiKey = apiKeyFromEnv ?? randomBytes(24).toString("hex");
  const webhookSecret = secretFromEnv ?? randomBytes(32).toString("hex");
  return {
    port: parseIntEnv(env, "PORT", 3000, 65535),
    // Mock local: escuta só em loopback por padrão (A6). Expor na rede
    // exige HOST=0.0.0.0 explícito.
    host: env.HOST ?? "127.0.0.1",
    apiKey,
    apiKeyGenerated: apiKeyFromEnv === undefined,
    webhookSecret,
    webhookSecretGenerated: secretFromEnv === undefined,
    seed: env.PIX_MOCK_SEED ?? "pix-mock-seed",
    dbPath: env.PIX_MOCK_DB_PATH ?? "./data/pix-mock.db",
    // Chave Pix do recebedor do MOCK — é um valor de simulação, nunca uma
    // chave real. O mock não recebe dinheiro de verdade.
    pixKey: env.PIX_MOCK_PIX_KEY ?? "pix-mock@exemplo.com.br",
    receiverName: env.PIX_MOCK_RECEIVER_NAME ?? "PIX MOCK",
    receiverCity: env.PIX_MOCK_RECEIVER_CITY ?? "BELO HORIZONTE",
    webhookRetryDelaysMs: parseDelaysEnv(
      env.PIX_MOCK_WEBHOOK_RETRY_DELAYS_MS,
      [1000, 5000, 25000],
    ),
    rateLimitMax: parseIntEnv(env, "PIX_MOCK_RATE_LIMIT_MAX", 60, 100_000),
    rateLimitWindowMs: parseIntEnv(env, "PIX_MOCK_RATE_LIMIT_WINDOW_MS", 60_000, 3_600_000),
    webhookAllowlist: parseWebhookAllowlist(env.PIX_MOCK_WEBHOOK_ALLOWLIST),
    webhookStrictSsrf: parseBoolEnv(env, "PIX_MOCK_WEBHOOK_STRICT_SSRF"),
  };
}
