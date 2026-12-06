import { createHmac } from "node:crypto";
import type { PixMockDb } from "../db.js";
import { isBlockedWebhookUrl } from "../ssrf.js";

/**
 * Entrega assíncrona de webhooks: nunca bloqueia a resposta da API.
 *
 * Fluxo: enqueue() registra a entrega (status pending) e agenda a primeira
 * tentativa imediata. Cada falha agenda a próxima com backoff exponencial
 * (padrão 1s, 5s, 25s). Após esgotar as tentativas, a entrega vai para a
 * DLQ (fila de mortos) e pode ser reenviada manualmente pela API/painel.
 *
 * Assinatura: HMAC-SHA256 do corpo, header X-Pix-Mock-Signature.
 * Resposta 2xx = entregue. Qualquer outro status, timeout (5s) ou erro de
 * rede conta como falha. O corpo do webhook nunca vai para log.
 */

export interface WebhookDispatcherOptions {
  db: PixMockDb;
  secret: string;
  retryDelaysMs: number[];
  fetchImpl?: typeof fetch;
}

const FETCH_TIMEOUT_MS = 5000;

export class WebhookDispatcher {
  private readonly db: PixMockDb;
  private readonly secret: string;
  private readonly retryDelaysMs: number[];
  private readonly fetchImpl: typeof fetch;
  private readonly timers = new Set<NodeJS.Timeout>();
  private closed = false;

  constructor(options: WebhookDispatcherOptions) {
    this.db = options.db;
    this.secret = options.secret;
    this.retryDelaysMs = options.retryDelaysMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** Registra a entrega e agenda a primeira tentativa (assíncrona). */
  enqueue(chargeId: string, url: string, eventType: string, payload: Record<string, unknown>): number {
    const body = JSON.stringify(payload);
    const signature = `sha256=${createHmac("sha256", this.secret).update(body, "utf8").digest("hex")}`;
    const delivery = this.db.insertWebhookDelivery({
      charge_id: chargeId,
      url,
      event_type: eventType,
      payload: body,
      signature,
    });
    this.scheduleAttempt(delivery.id, 0);
    return delivery.id;
  }

  /** Reenvio manual: zera as tentativas e agenda uma tentativa imediata. */
  retryNow(deliveryId: number): boolean {
    const delivery = this.db.getWebhookDelivery(deliveryId);
    if (!delivery || delivery.status === "delivered") return false;
    this.db.updateWebhookDelivery(deliveryId, {
      attempts: 0,
      status: "pending",
      last_error: null,
      next_retry_at: null,
    });
    this.scheduleAttempt(deliveryId, 0);
    return true;
  }

  close(): void {
    this.closed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private scheduleAttempt(deliveryId: number, delayMs: number): void {
    if (this.closed) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.attempt(deliveryId);
    }, delayMs);
    timer.unref();
    this.timers.add(timer);
  }

  private async attempt(deliveryId: number): Promise<void> {
    if (this.closed) return;
    const delivery = this.db.getWebhookDelivery(deliveryId);
    if (!delivery || delivery.status !== "pending") return;

    // SSRF (B10): URL bloqueada (metadata/link-local) nunca é buscada —
    // vai direto para a DLQ, sem retry (retry não resolveria).
    if (isBlockedWebhookUrl(delivery.url)) {
      const blockedError = "URL bloqueada (endereço reservado: metadata/link-local)";
      this.db.updateWebhookDelivery(deliveryId, { status: "dead", last_error: blockedError, next_retry_at: null });
      this.db.insertDlq({
        webhook_id: deliveryId,
        charge_id: delivery.charge_id,
        event_type: delivery.event_type,
        payload: delivery.payload,
        reason: blockedError,
      });
      this.db.insertEvent(delivery.charge_id, "webhook.dead", {
        webhook_id: deliveryId,
        event: delivery.event_type,
        attempts: 0,
        error: blockedError,
      });
      return;
    }

    const attemptNumber = delivery.attempts + 1;
    this.db.updateWebhookDelivery(deliveryId, { attempts: attemptNumber });

    let errorMessage: string | null = null;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const response = await this.fetchImpl(delivery.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-Pix-Mock-Signature": delivery.signature,
            "X-Pix-Mock-Event": delivery.event_type,
            "user-agent": "pix-mock/1.0",
          },
          body: delivery.payload,
          signal: controller.signal,
        });
        if (response.status >= 200 && response.status < 300) {
          // O app pode ter fechado durante o fetch: não tocar no banco.
          if (this.closed) return;
          this.db.updateWebhookDelivery(deliveryId, { status: "delivered", next_retry_at: null });
          this.db.insertEvent(delivery.charge_id, "webhook.delivered", {
            webhook_id: deliveryId,
            event: delivery.event_type,
            attempts: attemptNumber,
          });
          return;
        }
        errorMessage = `HTTP ${response.status}`;
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      errorMessage =
        err instanceof Error
          ? err.name === "AbortError"
            ? "timeout após 5s"
            : err.message
          : "erro desconhecido";
    }

    // O app pode ter fechado durante o fetch: não tocar no banco.
    if (this.closed) return;

    const maxAttempts = this.retryDelaysMs.length + 1;
    if (attemptNumber < maxAttempts) {
      const delay = this.retryDelaysMs[attemptNumber - 1];
      this.db.updateWebhookDelivery(deliveryId, {
        last_error: errorMessage,
        next_retry_at: new Date(Date.now() + delay).toISOString(),
      });
      this.db.insertEvent(delivery.charge_id, "webhook.failed", {
        webhook_id: deliveryId,
        event: delivery.event_type,
        attempts: attemptNumber,
        error: errorMessage,
        next_retry_in_ms: delay,
      });
      this.scheduleAttempt(deliveryId, delay);
      return;
    }

    // Tentativas esgotadas -> DLQ.
    this.db.updateWebhookDelivery(deliveryId, { status: "dead", last_error: errorMessage, next_retry_at: null });
    this.db.insertDlq({
      webhook_id: deliveryId,
      charge_id: delivery.charge_id,
      event_type: delivery.event_type,
      payload: delivery.payload,
      reason: `Falha após ${attemptNumber} tentativas: ${errorMessage ?? "sem resposta"}`,
    });
    this.db.insertEvent(delivery.charge_id, "webhook.dead", {
      webhook_id: deliveryId,
      event: delivery.event_type,
      attempts: attemptNumber,
      error: errorMessage,
    });
  }
}
