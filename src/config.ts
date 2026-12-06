import { randomBytes } from "node:crypto";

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
}

function parseIntEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`Variável ${name} inválida: "${raw}" (esperado inteiro positivo)`);
  }
  return parsed;
}

function parseDelaysEnv(raw: string | undefined, fallback: number[]): number[] {
  if (!raw) return fallback;
  const delays = raw.split(",").map((part) => Number.parseInt(part.trim(), 10));
  if (delays.some((d) => Number.isNaN(d) || d < 0)) {
    throw new Error(`PIX_MOCK_WEBHOOK_RETRY_DELAYS_MS inválido: "${raw}"`);
  }
  return delays;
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
    port: parseIntEnv(env, "PORT", 3000),
    host: env.HOST ?? "0.0.0.0",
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
    rateLimitMax: parseIntEnv(env, "PIX_MOCK_RATE_LIMIT_MAX", 60),
    rateLimitWindowMs: parseIntEnv(env, "PIX_MOCK_RATE_LIMIT_WINDOW_MS", 60_000),
  };
}
