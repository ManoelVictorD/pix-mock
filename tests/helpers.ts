import { loadConfig } from "../src/config.js";
import { buildApp, type BuiltApp } from "../src/server.js";

export const TEST_API_KEY = "test-api-key-123";
export const TEST_WEBHOOK_SECRET = "test-webhook-secret";

/** App de teste: banco em memória, chave fixa, retries curtíssimos. */
export function makeTestApp(
  envOverrides: Record<string, string> = {},
  options: { disableRateLimit?: boolean } = {},
): BuiltApp {
  const config = loadConfig({
    ...process.env,
    PIX_MOCK_API_KEY: TEST_API_KEY,
    PIX_MOCK_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    PIX_MOCK_SEED: "test-seed",
    PIX_MOCK_WEBHOOK_RETRY_DELAYS_MS: "10,20,30",
    ...envOverrides,
  });
  return buildApp({ config, inMemoryDb: true, disableRateLimit: options.disableRateLimit ?? true });
}

export function authHeaders(): Record<string, string> {
  return { "x-api-key": TEST_API_KEY, "content-type": "application/json" };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Aguarda uma condição (polling) em vez de dormir um tempo fixo.
 * Evita flakiness: o teste avança assim que a condição é verdadeira, e só
 * falha se ela não acontecer dentro do timeout. Use para entregas de
 * webhook/retries, que são assíncronos e variam com a carga da máquina.
 */
export async function waitFor(
  condition: () => boolean | Promise<boolean>,
  options: { timeoutMs?: number; intervalMs?: number; message?: string } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const intervalMs = options.intervalMs ?? 10;
  const started = Date.now();
  for (;;) {
    if (await condition()) return;
    if (Date.now() - started > timeoutMs) {
      throw new Error(options.message ?? `waitFor: condição não satisfeita em ${timeoutMs}ms`);
    }
    await sleep(intervalMs);
  }
}
