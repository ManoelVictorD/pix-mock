import { createHmac } from "node:crypto";
import type { PixMockDb, WebhookDeliveryRow } from "../db.js";
import {
  isAllowlistedWebhookUrl,
  isBlockedWebhookUrl,
  webhookHostVerdict,
  type DnsLookupFn,
  type WebhookSsrfPolicy,
} from "../ssrf.js";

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
  /** Lookup DNS injetável (testes usam DNS falso). */
  lookup?: DnsLookupFn;
  /** Política anti-SSRF (allowlist/modo estrito) aplicada a cada salto. */
  ssrfPolicy?: WebhookSsrfPolicy;
}

const FETCH_TIMEOUT_MS = 5000;
/** Teto total da tentativa (todos os saltos): redirect lento não segura. */
const ATTEMPT_DEADLINE_MS = 12_000;
/** Redirects seguidos no máximo (cada destino revalidado — B10). */
const MAX_REDIRECTS = 3;

export class WebhookDispatcher {
  private readonly db: PixMockDb;
  private readonly secret: string;
  private readonly retryDelaysMs: number[];
  private readonly fetchImpl: typeof fetch;
  private readonly lookup?: DnsLookupFn;
  private readonly ssrfPolicy: WebhookSsrfPolicy;
  private readonly timers = new Set<NodeJS.Timeout>();
  private closed = false;

  constructor(options: WebhookDispatcherOptions) {
    this.db = options.db;
    this.secret = options.secret;
    this.retryDelaysMs = options.retryDelaysMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.lookup = options.lookup;
    this.ssrfPolicy = options.ssrfPolicy ?? {};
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

  /** Retoma entregas pending persistidas (restart do processo). */
  resumePending(limit = 200): number {
    const pending = this.db.listWebhookDeliveries(undefined, "pending", limit);
    for (const delivery of pending) {
      const next = delivery.next_retry_at ? Date.parse(delivery.next_retry_at) : NaN;
      const delay = Number.isNaN(next) ? 0 : Math.min(Math.max(next - Date.now(), 0), 60_000);
      this.scheduleAttempt(delivery.id, delay);
    }
    return pending.length;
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

  /** Manda a entrega para a DLQ como bloqueada (sem retry: retry não resolveria). */
  private failBlocked(delivery: WebhookDeliveryRow, reason: string): void {
    this.db.updateWebhookDelivery(delivery.id, {
      status: "dead",
      last_error: reason,
      next_retry_at: null,
    });
    this.db.insertDlq({
      webhook_id: delivery.id,
      charge_id: delivery.charge_id,
      event_type: delivery.event_type,
      payload: delivery.payload,
      reason,
    });
    this.db.insertEvent(delivery.charge_id, "webhook.dead", {
      webhook_id: delivery.id,
      event: delivery.event_type,
      attempts: 0,
      error: reason,
    });
  }

  private async attempt(deliveryId: number): Promise<void> {
    if (this.closed) return;
    const delivery = this.db.getWebhookDelivery(deliveryId);
    if (!delivery || delivery.status !== "pending") return;

    // SSRF (B10): URL bloqueada (metadata/link-local) nunca é buscada —
    // vai direto para a DLQ, sem retry (retry não resolveria).
    if (isBlockedWebhookUrl(delivery.url, this.ssrfPolicy)) {
      this.failBlocked(delivery, "URL bloqueada (política anti-SSRF: reservado/allowlist/estrito)");
      return;
    }

    const attemptNumber = delivery.attempts + 1;
    this.db.updateWebhookDelivery(deliveryId, { attempts: attemptNumber });

    let errorMessage: string | null = null;
    try {
      // Redirects NÃO são seguidos pelo fetch (`redirect: "manual"`):
      // cada destino é revalidado antes do POST — um receiver público
      // que redirecionasse para 169.254.169.254 alcançaria o metadata
      // (A21 11/12/2026). O DNS do hostname também é checado a cada salto
      // (DNS rebinding): hostname que resolve para faixa bloqueada morre.
      let currentUrl = delivery.url;
      const originalOrigin = new URL(delivery.url).origin;
      const originalProtocol = new URL(delivery.url).protocol;
      const deadline = Date.now() + ATTEMPT_DEADLINE_MS;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (isBlockedWebhookUrl(currentUrl, this.ssrfPolicy)) {
          this.failBlocked(
            delivery,
            "URL bloqueada (redirect para endereço reservado: metadata/link-local)",
          );
          return;
        }
        let hostname: string;
        try {
          hostname = new URL(currentUrl).hostname;
        } catch {
          errorMessage = "URL de webhook inválida";
          break;
        }
        const allowlisted = isAllowlistedWebhookUrl(currentUrl, this.ssrfPolicy.allowlist ?? []);
        const verdict = await webhookHostVerdict(
          hostname, this.lookup, 3000, this.ssrfPolicy, allowlisted,
        );
        if (verdict === "blocked") {
          this.failBlocked(
            delivery,
            "URL bloqueada (hostname resolve para endereço reservado: metadata/link-local)",
          );
          return;
        }
        if (verdict === "unresolved") {
          // Fail-closed retentável: sem resolução confiável não há fetch
          // (DNS instável não vira passe livre para rebinding).
          errorMessage = "DNS do webhook não resolveu (fail-closed anti-SSRF)";
          break;
        }
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          errorMessage = "timeout total da tentativa de webhook (12s)";
          break;
        }
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          Math.min(FETCH_TIMEOUT_MS, remainingMs),
        );
        let response: Response;
        try {
          // Assinatura HMAC só para a origem original: redirect para
          // outra origem não recebe a assinatura (A6).
          const sameOrigin = new URL(currentUrl).origin === originalOrigin;
          response = await this.fetchImpl(currentUrl, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(sameOrigin ? { "X-Pix-Mock-Signature": delivery.signature } : {}),
              "X-Pix-Mock-Event": delivery.event_type,
              "user-agent": "pix-mock/1.0",
            },
            body: delivery.payload,
            signal: controller.signal,
            redirect: "manual",
          });
        } finally {
          clearTimeout(timeout);
        }
        // Corpo da resposta nunca é lido: cancelar libera o socket e
        // impede receiver lento de segurar a conexão (slow-loris).
        await response.body?.cancel().catch(() => undefined); // ESP-17: cancelar e limpeza de socket; se o corpo ja fechou, o status ja foi lido e manda no desfecho
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location");
          if (!location) {
            errorMessage = `redirect sem destino (HTTP ${response.status})`;
            break;
          }
          if (hop === MAX_REDIRECTS) {
            errorMessage = `redirects demais (limite ${MAX_REDIRECTS})`;
            break;
          }
          const nextUrl = new URL(location, currentUrl);
          // Downgrade https->http nunca: payload/assinatura não descem
          // para canal em claro por redirect do receiver.
          if (originalProtocol === "https:" && nextUrl.protocol !== "https:") {
            this.failBlocked(delivery, "URL bloqueada (redirect com downgrade https->http)");
            return;
          }
          currentUrl = nextUrl.toString();
          continue;
        }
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
        break;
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
