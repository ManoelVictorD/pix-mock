import type { FastifyPluginAsync, RawServerDefault } from "fastify";
import { z } from "zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { PixMockDb } from "../db.js";
import { ApiError } from "../errors.js";
import {
  ChargeDetailSchema,
  ChargeSchema,
  ChargeStatusSchema,
  CreateChargeSchema,
  DlqItemSchema,
  EventSchema,
  HealthSchema,
  SimulatePaySchema,
  SimulateRefundSchema,
  WebhookDeliverySchema,
} from "../schemas.js";
import { createCharge, expireCharge, simulatePay, simulateRefund } from "../services/charges.js";
import type { WebhookDispatcher } from "../services/dispatcher.js";
import type { AppConfig } from "../config.js";
import { isBlockedWebhookUrl } from "../ssrf.js";
import { createTxidGenerator } from "../seed.js";
import type { ChargeRow } from "../db.js";

export interface AppContext {
  db: PixMockDb;
  config: AppConfig;
  dispatcher: WebhookDispatcher;
  nextTxid: () => string;
  startedAt: number;
}

export function createContext(config: AppConfig, db: PixMockDb, dispatcher: WebhookDispatcher): AppContext {
  return {
    db,
    config,
    dispatcher,
    nextTxid: createTxidGenerator(config.seed),
    startedAt: Date.now(),
  };
}

function toChargeResponse(charge: ChargeRow, baseUrl: string) {
  return {
    id: charge.id,
    amount_cents: charge.amount_cents,
    paid_amount_cents: charge.paid_amount_cents,
    refunded_amount_cents: charge.refunded_amount_cents,
    description: charge.description,
    status: charge.status,
    brcode: charge.brcode,
    qr_png_url: `${baseUrl}/v1/charges/${charge.id}/qr.png`,
    qr_svg_url: `${baseUrl}/v1/charges/${charge.id}/qr.svg`,
    webhook_url: charge.webhook_url,
    created_at: charge.created_at,
    expires_at: charge.expires_at,
    paid_at: charge.paid_at,
  };
}

const ChargeIdParams = z.object({
  id: z.string().min(1).max(64).describe("txid da cobrança"),
});

const WebhookIdParams = z.object({
  id: z.string().regex(/^\d+$/, "ID de webhook deve ser numérico").describe("ID da entrega de webhook"),
});

const ListChargesQuery = z.object({
  status: ChargeStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

const ListEventsQuery = z.object({
  charge_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
});

const ListWebhooksQuery = z.object({
  charge_id: z.string().optional(),
  status: z.enum(["pending", "delivered", "dead"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export const apiRoutes: FastifyPluginAsync<
  { ctx: AppContext },
  RawServerDefault,
  ZodTypeProvider
> = async (app, { ctx }) => {
  const { db } = ctx;

  app.get("/health", {
    schema: { response: { 200: HealthSchema } },
  }, async () => ({
    ok: true as const,
    version: "1.0.0",
    uptime_seconds: Math.round((Date.now() - ctx.startedAt) / 1000),
  }));

  // ---- cobranças -----------------------------------------------------------
  app.post("/v1/charges", {
    schema: {
      body: CreateChargeSchema,
      response: { 201: ChargeSchema },
    },
  }, async (request, reply) => {
    // Política anti-SSRF configurada (allowlist/estrito) vale já na
    // criação — o schema estático cobre só as faixas sempre bloqueadas.
    if (
      request.body.webhook_url &&
      isBlockedWebhookUrl(request.body.webhook_url, {
        allowlist: ctx.config.webhookAllowlist,
        strict: ctx.config.webhookStrictSsrf,
      })
    ) {
      throw ApiError.badRequest(
        "webhook_url fora da política anti-SSRF (allowlist/modo estrito/reservado)",
      );
    }
    const charge = createCharge(ctx, request.body);
    return reply.code(201).send(toChargeResponse(charge, ""));
  });

  app.get("/v1/charges", {
    schema: {
      querystring: ListChargesQuery,
      response: { 200: z.array(ChargeSchema) },
    },
  }, async (request) => {
    const { status, limit } = request.query;
    return db.listCharges(status, limit).map((c) => toChargeResponse(c, ""));
  });

  app.get("/v1/charges/:id", {
    schema: { params: ChargeIdParams, response: { 200: ChargeDetailSchema } },
  }, async (request) => {
    const charge = db.getCharge(request.params.id);
    if (!charge) throw ApiError.notFound(`Cobrança ${request.params.id} não encontrada`);
    const events = db.listEvents(charge.id).map((e) => ({
      id: e.id,
      charge_id: e.charge_id,
      type: e.type,
      payload: JSON.parse(e.payload) as Record<string, unknown>,
      created_at: e.created_at,
    }));
    return { ...toChargeResponse(charge, ""), events };
  });

  app.post("/v1/charges/:id/simulate-pay", {
    schema: {
      params: ChargeIdParams,
      body: SimulatePaySchema,
      response: { 200: ChargeSchema },
    },
  }, async (request) => {
    const charge = simulatePay(ctx, request.params.id, request.body.amount_cents);
    return toChargeResponse(charge, "");
  });

  app.post("/v1/charges/:id/simulate-refund", {
    schema: {
      params: ChargeIdParams,
      body: SimulateRefundSchema,
      response: { 200: ChargeSchema },
    },
  }, async (request) => {
    const charge = simulateRefund(ctx, request.params.id, request.body.amount_cents, request.body.reason);
    return toChargeResponse(charge, "");
  });

  app.post("/v1/charges/:id/expire", {
    schema: { params: ChargeIdParams, response: { 200: ChargeSchema } },
  }, async (request) => {
    const charge = expireCharge(ctx, request.params.id);
    return toChargeResponse(charge, "");
  });

  // ---- QR Code -------------------------------------------------------------
  app.get("/v1/charges/:id/qr.png", {
    schema: { params: ChargeIdParams },
  }, async (request, reply) => {
    const charge = db.getCharge(request.params.id);
    if (!charge) throw ApiError.notFound(`Cobrança ${request.params.id} não encontrada`);
    const QRCode = (await import("qrcode")).default;
    const png = await QRCode.toBuffer(charge.brcode, { type: "png", margin: 1, width: 512 });
    return reply.header("content-type", "image/png").send(png);
  });

  app.get("/v1/charges/:id/qr.svg", {
    schema: { params: ChargeIdParams },
  }, async (request, reply) => {
    const charge = db.getCharge(request.params.id);
    if (!charge) throw ApiError.notFound(`Cobrança ${request.params.id} não encontrada`);
    const QRCode = (await import("qrcode")).default;
    const svg = await QRCode.toString(charge.brcode, { type: "svg", margin: 1, width: 512 });
    return reply.header("content-type", "image/svg+xml").send(svg);
  });

  // ---- eventos ---------------------------------------------------------------
  app.get("/v1/events", {
    schema: {
      querystring: ListEventsQuery,
      response: { 200: z.array(EventSchema) },
    },
  }, async (request) => {
    return db.listEvents(request.query.charge_id, request.query.limit).map((e) => ({
      id: e.id,
      charge_id: e.charge_id,
      type: e.type,
      payload: JSON.parse(e.payload) as Record<string, unknown>,
      created_at: e.created_at,
    }));
  });

  // ---- webhooks / DLQ ---------------------------------------------------------
  app.get("/v1/webhooks", {
    schema: {
      querystring: ListWebhooksQuery,
      response: { 200: z.array(WebhookDeliverySchema) },
    },
  }, async (request) => {
    return db
      .listWebhookDeliveries(request.query.charge_id, request.query.status, request.query.limit)
      .map((w) => ({
        id: w.id,
        charge_id: w.charge_id,
        url: w.url,
        event_type: w.event_type,
        attempts: w.attempts,
        status: w.status,
        last_error: w.last_error,
        next_retry_at: w.next_retry_at,
        created_at: w.created_at,
        updated_at: w.updated_at,
      }));
  });

  app.post("/v1/webhooks/retry/:id", {
    schema: { params: WebhookIdParams, response: { 200: WebhookDeliverySchema } },
  }, async (request) => {
    const id = Number.parseInt(request.params.id, 10);
    if (Number.isNaN(id)) throw ApiError.badRequest("ID de webhook inválido");
    const ok = ctx.dispatcher.retryNow(id);
    if (!ok) throw ApiError.notFound(`Entrega de webhook ${id} não encontrada ou já entregue`);
    const delivery = db.getWebhookDelivery(id);
    if (!delivery) throw ApiError.notFound(`Entrega de webhook ${id} não encontrada`);
    return {
      id: delivery.id,
      charge_id: delivery.charge_id,
      url: delivery.url,
      event_type: delivery.event_type,
      attempts: delivery.attempts,
      status: delivery.status,
      last_error: delivery.last_error,
      next_retry_at: delivery.next_retry_at,
      created_at: delivery.created_at,
      updated_at: delivery.updated_at,
    };
  });

  app.get("/v1/dlq", {
    schema: { response: { 200: z.array(DlqItemSchema) } },
  }, async () => {
    return db.listDlq().map((d) => ({
      id: d.id,
      webhook_id: d.webhook_id,
      charge_id: d.charge_id,
      event_type: d.event_type,
      failed_at: d.failed_at,
      reason: d.reason,
    }));
  });
};
