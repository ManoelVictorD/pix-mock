import type { AppConfig } from "../config.js";
import type { ChargeRow, PixMockDb } from "../db.js";
import { buildBrCode } from "../brcode.js";
import { ApiError } from "../errors.js";
import type { CreateChargeInput } from "../schemas.js";
import type { WebhookDispatcher } from "./dispatcher.js";

/**
 * Ciclo de vida da cobrança Pix (simulada):
 *   pending -> paid (simulate-pay) -> refunded | partially_refunded
 *   pending -> expired (simulate-expire)
 *
 * Toda transição grava um evento append-only e, se a cobrança tiver
 * webhook_url, dispara o webhook correspondente (assíncrono).
 */

export interface ChargeServiceDeps {
  db: PixMockDb;
  config: AppConfig;
  nextTxid: () => string;
  dispatcher: WebhookDispatcher;
}

function webhookPayload(charge: ChargeRow, event: string): Record<string, unknown> {
  return {
    event,
    charge_id: charge.id,
    amount_cents: charge.amount_cents,
    paid_amount_cents: charge.paid_amount_cents,
    refunded_amount_cents: charge.refunded_amount_cents,
    status: charge.status,
    created_at: new Date().toISOString(),
  };
}

function dispatchIfConfigured(deps: ChargeServiceDeps, charge: ChargeRow, event: string): void {
  if (!charge.webhook_url) return;
  deps.dispatcher.enqueue(charge.id, charge.webhook_url, event, webhookPayload(charge, event));
}

export function createCharge(deps: ChargeServiceDeps, input: CreateChargeInput): ChargeRow {
  // Seed determinístico + banco persistente: após restart o contador
  // recomeça e o txid colide. Tenta o próximo até achar um livre.
  for (let attempt = 0; attempt < 1000; attempt++) {
    const txid = deps.nextTxid();
    if (deps.db.getCharge(txid)) continue;
    try {
      return insertCharge(deps, input, txid);
    } catch (err) {
      if (err instanceof Error && /UNIQUE|constraint/i.test(err.message)) continue;
      throw err;
    }
  }
  throw ApiError.conflict("Não foi possível gerar um txid livre");
}

function insertCharge(
  deps: ChargeServiceDeps,
  input: CreateChargeInput,
  txid: string,
): ChargeRow {
  const brcode = buildBrCode({
    pixKey: deps.config.pixKey,
    receiverName: deps.config.receiverName,
    receiverCity: deps.config.receiverCity,
    amountCents: input.amount_cents,
    txid,
  });
  const now = new Date();
  const charge: ChargeRow = {
    id: txid,
    amount_cents: input.amount_cents,
    paid_amount_cents: 0,
    refunded_amount_cents: 0,
    description: input.description ?? null,
    status: "pending",
    brcode,
    webhook_url: input.webhook_url ?? null,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + input.expires_in_seconds * 1000).toISOString(),
    paid_at: null,
  };
  deps.db.insertCharge(charge);
  deps.db.insertEvent(txid, "charge.created", {
    amount_cents: input.amount_cents,
    description: input.description ?? null,
    expires_at: charge.expires_at,
  });
  dispatchIfConfigured(deps, charge, "charge.created");
  return charge;
}

export function simulatePay(
  deps: ChargeServiceDeps,
  chargeId: string,
  amountCents?: number,
): ChargeRow {
  const charge = deps.db.getCharge(chargeId);
  if (!charge) throw ApiError.notFound(`Cobrança ${chargeId} não encontrada`);
  if (charge.status !== "pending") {
    throw ApiError.conflict(
      `Cobrança ${charge.id} não pode ser paga: status atual é ${charge.status}`,
    );
  }
  // Vencida não é pagável: expira de verdade antes de recusar (A22).
  if (Date.parse(charge.expires_at) <= Date.now()) {
    deps.db.updateCharge(chargeId, { status: "expired" });
    deps.db.insertEvent(chargeId, "charge.expired", {});
    const expired = deps.db.getCharge(chargeId);
    if (expired) dispatchIfConfigured(deps, expired, "charge.expired");
    throw ApiError.conflict(`Cobrança ${charge.id} vencida — não pode ser paga`);
  }
  const amount = amountCents ?? charge.amount_cents;
  if (amount > charge.amount_cents) {
    throw ApiError.badRequest(
      `Valor do pagamento (${amount} centavos) maior que o valor da cobrança (${charge.amount_cents} centavos)`,
    );
  }
  deps.db.updateCharge(chargeId, {
    status: "paid",
    paid_amount_cents: amount,
    paid_at: new Date().toISOString(),
  });
  const updated = deps.db.getCharge(chargeId);
  if (!updated) throw new Error("Cobrança sumiu após atualização");
  deps.db.insertEvent(chargeId, "charge.paid", { amount_cents: amount });
  dispatchIfConfigured(deps, updated, "charge.paid");
  return updated;
}

export function simulateRefund(
  deps: ChargeServiceDeps,
  chargeId: string,
  amountCents?: number,
  reason?: string,
): ChargeRow {
  const charge = deps.db.getCharge(chargeId);
  if (!charge) throw ApiError.notFound(`Cobrança ${chargeId} não encontrada`);
  if (charge.status !== "paid" && charge.status !== "partially_refunded") {
    throw ApiError.conflict(
      `Cobrança ${charge.id} não pode ser estornada: status atual é ${charge.status}`,
    );
  }
  const refundable = charge.paid_amount_cents - charge.refunded_amount_cents;
  const amount = amountCents ?? refundable;
  if (amount > refundable) {
    throw ApiError.badRequest(
      `Valor do estorno (${amount} centavos) maior que o valor estornável (${refundable} centavos)`,
    );
  }
  const newRefunded = charge.refunded_amount_cents + amount;
  const status = newRefunded >= charge.paid_amount_cents ? "refunded" : "partially_refunded";
  deps.db.updateCharge(chargeId, { status, refunded_amount_cents: newRefunded });
  const updated = deps.db.getCharge(chargeId);
  if (!updated) throw new Error("Cobrança sumiu após atualização");
  deps.db.insertEvent(chargeId, "charge.refunded", {
    amount_cents: amount,
    refunded_total_cents: newRefunded,
    reason: reason ?? null,
  });
  dispatchIfConfigured(deps, updated, "charge.refunded");
  return updated;
}

export function expireCharge(deps: ChargeServiceDeps, chargeId: string): ChargeRow {
  const charge = deps.db.getCharge(chargeId);
  if (!charge) throw ApiError.notFound(`Cobrança ${chargeId} não encontrada`);
  if (charge.status !== "pending") {
    throw ApiError.conflict(
      `Cobrança ${charge.id} não pode expirar: status atual é ${charge.status}`,
    );
  }
  deps.db.updateCharge(chargeId, { status: "expired" });
  const updated = deps.db.getCharge(chargeId);
  if (!updated) throw new Error("Cobrança sumiu após atualização");
  deps.db.insertEvent(chargeId, "charge.expired", {});
  dispatchIfConfigured(deps, updated, "charge.expired");
  return updated;
}
