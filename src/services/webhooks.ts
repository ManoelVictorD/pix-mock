import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Assinatura HMAC-SHA256 do corpo do webhook.
 * Header enviado: X-Pix-Mock-Signature: sha256=<hex>
 * O cliente verifica com o segredo compartilhado (PIX_MOCK_WEBHOOK_SECRET).
 */
export function signWebhookPayload(secret: string, body: string): string {
  const hmac = createHmac("sha256", secret).update(body, "utf8").digest("hex");
  return `sha256=${hmac}`;
}

/** Verifica uma assinatura recebida, em tempo constante. */
export function verifyWebhookSignature(secret: string, body: string, signature: string): boolean {
  const expected = signWebhookPayload(secret, body);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
