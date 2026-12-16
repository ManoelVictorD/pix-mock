import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";
import { PixMockDb } from "../src/db.js";
import { WebhookDispatcher } from "../src/services/dispatcher.js";
import { isBlockedResolvedAddress, isBlockedWebhookUrl, webhookHostResolvesToBlocked } from "../src/ssrf.js";
import { authHeaders, makeTestApp, waitFor } from "./helpers.js";

describe("isBlockedWebhookUrl (unidade)", () => {
  it("bloqueia metadata/link-local 169.254.0.0/16", () => {
    expect(isBlockedWebhookUrl("http://169.254.169.254/latest/meta-data/")).toBe(true);
    expect(isBlockedWebhookUrl("http://169.254.1.2/")).toBe(true);
  });

  it("bloqueia formas disfarçadas do mesmo IP (decimal, hex, IPv6 mapeado)", () => {
    expect(isBlockedWebhookUrl("http://2852039166/")).toBe(true); // 169.254.169.254 em decimal
    expect(isBlockedWebhookUrl("http://0xa9.0xfe.0xa9.0xfe/")).toBe(true); // em hex
    expect(isBlockedWebhookUrl("http://[::ffff:169.254.169.254]/")).toBe(true); // IPv4-mapped
  });

  it("bloqueia 0.0.0.0/8 e URL inválida (falha fechada)", () => {
    expect(isBlockedWebhookUrl("http://0.0.0.0/")).toBe(true);
    expect(isBlockedWebhookUrl("não-é-url")).toBe(true);
  });

  it("permite localhost e RFC1918 (receivers locais do dev, por desenho)", () => {
    expect(isBlockedWebhookUrl("http://localhost:4000/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://127.0.0.1:4000/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://192.168.1.10/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://10.0.0.5/hook")).toBe(false);
    expect(isBlockedWebhookUrl("https://empresa.exemplo/webhook")).toBe(false);
  });
});

describe("SSRF no POST /v1/charges (B10)", () => {
  let built: BuiltApp;

  beforeEach(() => {
    built = makeTestApp();
  });

  afterEach(async () => {
    await built.app.close();
  });

  async function createCharge(webhook_url: string) {
    return built.app.inject({
      method: "POST",
      url: "/v1/charges",
      headers: authHeaders(),
      payload: { amount_cents: 100, webhook_url },
    });
  }

  it("webhook_url de metadata -> 400", async () => {
    const res = await createCharge("http://169.254.169.254/latest/meta-data/");
    expect(res.statusCode).toBe(400);
  });

  it("webhook_url em forma decimal do metadata -> 400", async () => {
    const res = await createCharge("http://2852039166/");
    expect(res.statusCode).toBe(400);
  });

  it("webhook_url 0.0.0.0 -> 400", async () => {
    const res = await createCharge("http://0.0.0.0/hook");
    expect(res.statusCode).toBe(400);
  });

  it("webhook_url localhost/RFC1918 continua aceito", async () => {
    expect((await createCharge("http://localhost:4000/hook")).statusCode).toBe(201);
    expect((await createCharge("http://192.168.1.10/hook")).statusCode).toBe(201);
  });
});

describe("SSRF no dispatcher (defesa em profundidade)", () => {
  it("entrega com URL bloqueada nunca faz fetch e vai para a DLQ", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const db = new PixMockDb(":memory:");
    const dispatcher = new WebhookDispatcher({ db, secret: "segredo-de-teste", retryDelaysMs: [10, 20], fetchImpl });
    const now = new Date().toISOString();
    db.insertCharge({
      id: "PMSSRF000000000000000001",
      amount_cents: 100,
      description: null,
      status: "pending",
      brcode: "000201",
      webhook_url: null,
      created_at: now,
      expires_at: now,
    });
    const deliveryId = dispatcher.enqueue(
      "PMSSRF000000000000000001",
      "http://169.254.169.254/latest/meta-data/",
      "charge.paid",
      { event: "charge.paid" },
    );
    await waitFor(() => db.getWebhookDelivery(deliveryId)?.status === "dead", {
      message: "entrega bloqueada deveria ir para dead",
    });
    expect(calls).toHaveLength(0); // nenhum fetch foi feito
    const dlq = db.listDlq();
    expect(dlq.some((d) => d.webhook_id === deliveryId)).toBe(true);
    dispatcher.close();
  });

  // A21 11/12/2026 — DNS rebinding: hostname que resolve para metadata.
  it("hostname que resolve para 169.254.169.254 nunca faz fetch e vai para a DLQ", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const lookup = async () => [{ address: "169.254.169.254", family: 4 }];
    const db = new PixMockDb(":memory:");
    const dispatcher = new WebhookDispatcher({
      db, secret: "segredo-de-teste", retryDelaysMs: [10, 20], fetchImpl, lookup,
    });
    const now = new Date().toISOString();
    db.insertCharge({
      id: "PMSSRF000000000000000002",
      amount_cents: 100, description: null, status: "pending", brcode: "000201",
      webhook_url: null, created_at: now, expires_at: now,
    });
    const deliveryId = dispatcher.enqueue(
      "PMSSRF000000000000000002",
      "http://recebedor.exemplo.com/hook",
      "charge.paid",
      { event: "charge.paid" },
    );
    await waitFor(() => db.getWebhookDelivery(deliveryId)?.status === "dead", {
      message: "entrega com DNS para metadata deveria ir para dead",
    });
    expect(calls).toHaveLength(0);
    expect(db.getWebhookDelivery(deliveryId)!.last_error).toMatch(/resolve para endereço reservado/);
    dispatcher.close();
  });

  // A21 11/12/2026 — redirect para metadata: o fetch não segue sozinho.
  it("redirect 302 para 169.254.169.254 nunca alcança o metadata e vai para a DLQ", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      // Comparação por hostname exato (não substring): o includes() aqui
      // gerava CodeQL js/incomplete-url-substring-sanitization #11/#12 —
      // "recebedor.exemplo.com.evil.com" casaria o substring. O mock de
      // teste roteia pelo hostname exato, como o controle real em src/.
      if (new URL(String(url)).hostname === "recebedor.exemplo.com") {
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const db = new PixMockDb(":memory:");
    const dispatcher = new WebhookDispatcher({
      db, secret: "segredo-de-teste", retryDelaysMs: [10, 20], fetchImpl, lookup,
    });
    const now = new Date().toISOString();
    db.insertCharge({
      id: "PMSSRF000000000000000003",
      amount_cents: 100, description: null, status: "pending", brcode: "000201",
      webhook_url: null, created_at: now, expires_at: now,
    });
    const deliveryId = dispatcher.enqueue(
      "PMSSRF000000000000000003",
      "http://recebedor.exemplo.com/hook",
      "charge.paid",
      { event: "charge.paid" },
    );
    await waitFor(() => db.getWebhookDelivery(deliveryId)?.status === "dead", {
      message: "entrega com redirect para metadata deveria ir para dead",
    });
    expect(calls).toEqual(["http://recebedor.exemplo.com/hook"]); // só o primeiro salto
    expect(db.getWebhookDelivery(deliveryId)!.last_error).toMatch(/redirect para endereço reservado/);
    dispatcher.close();
  });

  it("redirect para URL pública válida é seguido e entrega", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      // Comparação por hostname exato (não substring): o includes() aqui
      // gerava CodeQL js/incomplete-url-substring-sanitization #11/#12 —
      // "recebedor.exemplo.com.evil.com" casaria o substring. O mock de
      // teste roteia pelo hostname exato, como o controle real em src/.
      if (new URL(String(url)).hostname === "recebedor.exemplo.com") {
        return new Response(null, { status: 302, headers: { location: "http://destino.exemplo.com/fim" } });
      }
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const db = new PixMockDb(":memory:");
    const dispatcher = new WebhookDispatcher({
      db, secret: "segredo-de-teste", retryDelaysMs: [10, 20], fetchImpl, lookup,
    });
    const now = new Date().toISOString();
    db.insertCharge({
      id: "PMSSRF000000000000000004",
      amount_cents: 100, description: null, status: "pending", brcode: "000201",
      webhook_url: null, created_at: now, expires_at: now,
    });
    const deliveryId = dispatcher.enqueue(
      "PMSSRF000000000000000004",
      "http://recebedor.exemplo.com/hook",
      "charge.paid",
      { event: "charge.paid" },
    );
    await waitFor(() => db.getWebhookDelivery(deliveryId)?.status === "delivered", {
      message: "entrega com redirect válido deveria ser entregue",
    });
    expect(calls).toEqual([
      "http://recebedor.exemplo.com/hook",
      "http://destino.exemplo.com/fim",
    ]);
    dispatcher.close();
  });

  it("redirect em loop (mais de 3 saltos) vira erro, não loop infinito", async () => {
    const fetchImpl = (async () =>
      new Response(null, { status: 302, headers: { location: "http://recebedor.exemplo.com/hook" } })
    ) as unknown as typeof fetch;
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const db = new PixMockDb(":memory:");
    const dispatcher = new WebhookDispatcher({
      db, secret: "segredo-de-teste", retryDelaysMs: [10], fetchImpl, lookup,
    });
    const now = new Date().toISOString();
    db.insertCharge({
      id: "PMSSRF000000000000000005",
      amount_cents: 100, description: null, status: "pending", brcode: "000201",
      webhook_url: null, created_at: now, expires_at: now,
    });
    const deliveryId = dispatcher.enqueue(
      "PMSSRF000000000000000005",
      "http://recebedor.exemplo.com/hook",
      "charge.paid",
      { event: "charge.paid" },
    );
    await waitFor(() => db.getWebhookDelivery(deliveryId)?.status === "dead", {
      message: "entrega com loop de redirect deveria ir para dead",
    });
    expect(db.getWebhookDelivery(deliveryId)!.last_error).toMatch(/redirects demais/);
    dispatcher.close();
  });
});

describe("webhookHostResolvesToBlocked (unidade)", () => {
  it("detecta hostname que resolve para metadata, inclusive IPv4-mapeado", async () => {
    const toMetadata = async () => [{ address: "169.254.169.254", family: 4 }];
    expect(await webhookHostResolvesToBlocked("recebedor.exemplo.com", toMetadata)).toBe(true);
    const toMapped = async () => [{ address: "::ffff:169.254.169.254", family: 6 }];
    expect(await webhookHostResolvesToBlocked("recebedor.exemplo.com", toMapped)).toBe(true);
    const toZero = async () => [{ address: "0.1.2.3", family: 4 }];
    expect(await webhookHostResolvesToBlocked("recebedor.exemplo.com", toZero)).toBe(true);
  });

  it("permite hostname que resolve para IP público ou local (por desenho)", async () => {
    const toPublic = async () => [{ address: "93.184.216.34", family: 4 }];
    expect(await webhookHostResolvesToBlocked("recebedor.exemplo.com", toPublic)).toBe(false);
    const toLocal = async () => [{ address: "127.0.0.1", family: 4 }];
    expect(await webhookHostResolvesToBlocked("localhost", toLocal)).toBe(false);
  });

  it("falha de DNS bloqueia (fail-closed, elevação 16/12/2026)", async () => {
    const failing = async (): Promise<{ address: string; family: number }[]> => {
      throw new Error("ENOTFOUND");
    };
    expect(await webhookHostResolvesToBlocked("recebedor.exemplo.com", failing)).toBe(true);
  });

  it("isBlockedResolvedAddress cobre literal e mapeado", () => {
    expect(isBlockedResolvedAddress("169.254.169.254")).toBe(true);
    expect(isBlockedResolvedAddress("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedResolvedAddress("0.0.0.0")).toBe(true);
    expect(isBlockedResolvedAddress("93.184.216.34")).toBe(false);
    expect(isBlockedResolvedAddress("127.0.0.1")).toBe(false);
  });
});

describe("loadConfig (B1)", () => {
  it("PIX_MOCK_API_KEY com menos de 16 caracteres é rejeitada", () => {
    expect(() => loadConfig({ PIX_MOCK_API_KEY: "curta" })).toThrow(/16/);
  });

  it("PIX_MOCK_WEBHOOK_SECRET com menos de 16 caracteres é rejeitado", () => {
    expect(() => loadConfig({ PIX_MOCK_WEBHOOK_SECRET: "curto" })).toThrow(/16/);
  });
});
