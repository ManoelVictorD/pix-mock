import { z } from "zod";
import { isBlockedWebhookUrl } from "./ssrf.js";

/**
 * Esquemas Zod v4 — fonte única de verdade para validação, tipos e OpenAPI.
 * Dinheiro sempre em centavos inteiros. Nenhum float em valores de R$.
 */

export const ChargeStatusSchema = z.enum([
  "pending",
  "paid",
  "expired",
  "refunded",
  "partially_refunded",
]);

export const CreateChargeSchema = z.object({
  amount_cents: z
    .int("amount_cents deve ser um inteiro (centavos)")
    .positive("amount_cents deve ser maior que zero")
    .max(99_999_999_999, "amount_cents excede o máximo permitido"),
  description: z.string().trim().max(200, "description com no máximo 200 caracteres").optional(),
  expires_in_seconds: z
    .int("expires_in_seconds deve ser um inteiro")
    .min(60, "expires_in_seconds mínimo é 60")
    .max(30 * 24 * 3600, "expires_in_seconds máximo é 30 dias")
    .optional()
    .default(3600),
  webhook_url: z
    .url("webhook_url deve ser uma URL válida")
    .refine((u) => u.startsWith("http://") || u.startsWith("https://"), {
      message: "webhook_url deve usar http:// ou https://",
    })
    .refine((u) => !isBlockedWebhookUrl(u), {
      message: "webhook_url aponta para endereço reservado (metadata/link-local) — bloqueado",
    })
    .max(2048, "webhook_url com no máximo 2048 caracteres")
    .optional(),
});

export const ChargeSchema = z.object({
  id: z.string().describe("txid da cobrança (identificador público)"),
  amount_cents: z.int().describe("Valor da cobrança, em centavos"),
  paid_amount_cents: z.int().describe("Valor já pago, em centavos"),
  refunded_amount_cents: z.int().describe("Valor já estornado, em centavos"),
  description: z.string().nullable(),
  status: ChargeStatusSchema,
  brcode: z.string().describe("Payload BR Code (string copia e cola do Pix)"),
  qr_png_url: z.string().describe("URL do QR Code em PNG"),
  qr_svg_url: z.string().describe("URL do QR Code em SVG"),
  webhook_url: z.string().nullable(),
  created_at: z.string(),
  expires_at: z.string(),
  paid_at: z.string().nullable(),
});

export const SimulatePaySchema = z.object({
  amount_cents: z.int().positive("amount_cents deve ser maior que zero").max(99_999_999_999, "amount_cents excede o máximo permitido").optional(),
});

export const SimulateRefundSchema = z.object({
  amount_cents: z.int().positive("amount_cents deve ser maior que zero").max(99_999_999_999, "amount_cents excede o máximo permitido").optional(),
  reason: z.string().trim().max(200, "reason com no máximo 200 caracteres").optional(),
});

export const EventSchema = z.object({
  id: z.int(),
  charge_id: z.string(),
  type: z.string().describe("ex.: charge.created, charge.paid, webhook.delivered"),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});

export const ChargeDetailSchema = ChargeSchema.extend({
  events: z.array(EventSchema),
});

export const WebhookDeliverySchema = z.object({
  id: z.int(),
  charge_id: z.string(),
  url: z.string(),
  event_type: z.string(),
  attempts: z.int(),
  status: z.enum(["pending", "delivered", "dead"]),
  last_error: z.string().nullable(),
  next_retry_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const DlqItemSchema = z.object({
  id: z.int(),
  webhook_id: z.int(),
  charge_id: z.string(),
  event_type: z.string(),
  failed_at: z.string(),
  reason: z.string(),
});

export const HealthSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
  uptime_seconds: z.number(),
});

export const ErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  statusCode: z.int(),
});

export type CreateChargeInput = z.infer<typeof CreateChargeSchema>;
export type ChargeResponse = z.infer<typeof ChargeSchema>;
export type ChargeDetailResponse = z.infer<typeof ChargeDetailSchema>;
