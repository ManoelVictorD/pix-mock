import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { PixMockDb } from "../src/db.js";
import { WebhookDispatcher } from "../src/services/dispatcher.js";
import { signWebhookPayload, verifyWebhookSignature } from "../src/services/webhooks.js";
import { waitFor } from "./helpers.js";

const SECRET = "segredo-de-teste";

function makeDispatcher(
  fetchImpl: typeof fetch,
  delays: number[] = [10, 20, 30],
): { db: PixMockDb; dispatcher: WebhookDispatcher } {
  const db = new PixMockDb(":memory:");
  const dispatcher = new WebhookDispatcher({ db, secret: SECRET, retryDelaysMs: delays, fetchImpl });
  return { db, dispatcher };
}

/** A tabela webhooks referencia charges(id): semeia a cobrança antes do enqueue. */
function seedCharge(db: PixMockDb, id: string): void {
  const now = new Date().toISOString();
  db.insertCharge({
    id,
    amount_cents: 100,
    description: null,
    status: "pending",
    brcode: "000201",
    webhook_url: null,
    created_at: now,
    expires_at: now,
  });
}

describe("HMAC do webhook", () => {
  it("assina com o prefixo sha256= e 64 hexadecimais", () => {
    const sig = signWebhookPayload(SECRET, '{"event":"charge.paid"}');
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it("a mesma entrada gera sempre a mesma assinatura", () => {
    expect(signWebhookPayload(SECRET, "corpo")).toBe(signWebhookPayload(SECRET, "corpo"));
  });

  it("segredo diferente gera assinatura diferente", () => {
    expect(signWebhookPayload(SECRET, "corpo")).not.toBe(signWebhookPayload("outro", "corpo"));
  });

  it("verify aceita a assinatura correta e rejeita a errada", () => {
    const body = '{"event":"charge.paid","charge_id":"PM1"}';
    const sig = signWebhookPayload(SECRET, body);
    expect(verifyWebhookSignature(SECRET, body, sig)).toBe(true);
    expect(verifyWebhookSignature(SECRET, body, "sha256=" + "0".repeat(64))).toBe(false);
    expect(verifyWebhookSignature(SECRET, "outro corpo", sig)).toBe(false);
  });
});

describe("entrega de webhook", () => {
  it("entrega na primeira tentativa e marca como delivered", async () => {
    const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      received.push({ headers: init?.headers as Record<string, string>, body: String(init?.body) });
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl);
    seedCharge(db, "PMTESTE1");
    const id = dispatcher.enqueue("PMTESTE1", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
      charge_id: "PMTESTE1",
    });
    await waitFor(() => db.getWebhookDelivery(id)?.status === "delivered");
    const delivery = db.getWebhookDelivery(id)!;
    expect(delivery.status).toBe("delivered");
    expect(delivery.attempts).toBe(1);
    expect(received).toHaveLength(1);
    const signature = String(received[0].headers["X-Pix-Mock-Signature"]);
    expect(verifyWebhookSignature(SECRET, received[0].body, signature)).toBe(true);
    expect(received[0].headers["X-Pix-Mock-Event"]).toBe("charge.paid");
    dispatcher.close();
    db.close();
  });

  it("falha 2 vezes e entrega na terceira (retry com backoff)", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(null, { status: calls < 3 ? 500 : 200 });
    }) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl);
    seedCharge(db, "PMTESTE2");
    const id = dispatcher.enqueue("PMTESTE2", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
    });
    await waitFor(() => {
      const d = db.getWebhookDelivery(id);
      return d?.status === "delivered" && d.attempts === 3;
    });
    const delivery = db.getWebhookDelivery(id)!;
    expect(delivery.status).toBe("delivered");
    expect(delivery.attempts).toBe(3);
    expect(calls).toBe(3);
    dispatcher.close();
    db.close();
  });

  it("após esgotar as tentativas vai para a DLQ como dead", async () => {
    const fetchImpl = (async () => new Response(null, { status: 503 })) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl, [10, 20]);
    seedCharge(db, "PMTESTE3");
    const id = dispatcher.enqueue("PMTESTE3", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
    });
    await waitFor(() => db.getWebhookDelivery(id)?.status === "dead");
    const delivery = db.getWebhookDelivery(id)!;
    expect(delivery.status).toBe("dead");
    expect(delivery.attempts).toBe(3); // 1 inicial + 2 retries
    expect(db.countDlq()).toBe(1);
    const dlq = db.listDlq();
    expect(dlq[0].charge_id).toBe("PMTESTE3");
    expect(dlq[0].reason).toMatch(/503/);
    const events = db.listEvents("PMTESTE3").map((e) => e.type);
    expect(events).toContain("webhook.dead");
    dispatcher.close();
    db.close();
  });

  it("erro de rede (URL inalcançável) também conta como falha e vai para a DLQ", async () => {
    const fetchImpl = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl, [10]);
    seedCharge(db, "PMTESTE4");
    const id = dispatcher.enqueue("PMTESTE4", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
    });
    await waitFor(() => db.getWebhookDelivery(id)?.status === "dead");
    expect(db.getWebhookDelivery(id)!.status).toBe("dead");
    expect(db.countDlq()).toBe(1);
    dispatcher.close();
    db.close();
  });

  it("retry manual reenvia uma entrega morta e ela é entregue", async () => {
    let fail = true;
    const fetchImpl = (async () =>
      new Response(null, { status: fail ? 500 : 200 })) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl, [10]);
    seedCharge(db, "PMTESTE5");
    const id = dispatcher.enqueue("PMTESTE5", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
    });
    await waitFor(() => db.getWebhookDelivery(id)?.status === "dead");
    expect(db.getWebhookDelivery(id)!.status).toBe("dead");
    fail = false;
    expect(dispatcher.retryNow(id)).toBe(true);
    await waitFor(() => db.getWebhookDelivery(id)?.status === "delivered");
    const delivery = db.getWebhookDelivery(id)!;
    expect(delivery.status).toBe("delivered");
    expect(delivery.attempts).toBe(1); // tentativas zeradas no reenvio manual
    dispatcher.close();
    db.close();
  });

  it("retry manual de entrega inexistente ou já entregue retorna false", async () => {
    const fetchImpl = (async () => new Response(null, { status: 200 })) as typeof fetch;
    const { db, dispatcher } = makeDispatcher(fetchImpl);
    expect(dispatcher.retryNow(999)).toBe(false);
    seedCharge(db, "PMTESTE6");
    const id = dispatcher.enqueue("PMTESTE6", "http://localhost:9/hook", "charge.paid", {
      event: "charge.paid",
    });
    await waitFor(() => db.getWebhookDelivery(id)?.status === "delivered");
    expect(db.getWebhookDelivery(id)!.status).toBe("delivered");
    expect(dispatcher.retryNow(id)).toBe(false);
    dispatcher.close();
    db.close();
  });

  it("entrega real contra um servidor HTTP local recebe o payload assinado", async () => {
    const received: { signature: string; event: string; body: string }[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        received.push({
          signature: String(req.headers["x-pix-mock-signature"]),
          event: String(req.headers["x-pix-mock-event"]),
          body,
        });
        res.writeHead(200).end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const { db, dispatcher } = makeDispatcher(fetch, [10, 20, 30]);
    seedCharge(db, "PMTESTE7");
    dispatcher.enqueue("PMTESTE7", `http://127.0.0.1:${port}/hook`, "charge.paid", {
      event: "charge.paid",
      charge_id: "PMTESTE7",
    });
    await waitFor(() => received.length === 1);
    expect(received).toHaveLength(1);
    expect(received[0].event).toBe("charge.paid");
    expect(verifyWebhookSignature(SECRET, received[0].body, received[0].signature)).toBe(true);
    expect(JSON.parse(received[0].body).charge_id).toBe("PMTESTE7");
    dispatcher.close();
    db.close();
    server.close();
  });
});
