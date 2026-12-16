import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { buildBrCode, normalizeBrCodeText, parseBrCode, validateBrCode } from "../src/brcode.js";
import { isBlockedWebhookUrl } from "../src/ssrf.js";
import { authHeaders, makeTestApp } from "./helpers.js";

/**
 * Teste adversário — pix-mock (A21, baseline v2.3, 2026-12-07).
 *
 * Vetores contra a API HTTP (via inject), o BR Code e o bloqueio SSRF.
 * Achado real corrigido na mesma passada: o rate limit geral era
 * indexado pela X-Api-Key apresentada — girar chaves falsas burlava o
 * limite (tudo virava 401 barato, sem 429). Agora é indexado pelo IP.
 */
describe("autenticação — chave fora do header não vale", () => {
  let built: BuiltApp;
  beforeEach(() => { built = makeTestApp(); });
  afterEach(async () => { await built.app.close(); });

  it("sem X-Api-Key → 401", async () => {
    const res = await built.app.inject({ method: "GET", url: "/v1/charges" });
    expect(res.statusCode).toBe(401);
  });

  it("chave errada → 401", async () => {
    const res = await built.app.inject({
      method: "GET", url: "/v1/charges",
      headers: { "x-api-key": "chave-errada" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("chave na query string → 401 (só vale no header)", async () => {
    const res = await built.app.inject({
      method: "GET", url: "/v1/charges?x-api-key=chave-de-teste-fixa",
    });
    expect(res.statusCode).toBe(401);
  });

  it("chave vazia ou com espaço → 401", async () => {
    for (const key of ["", " chave-de-teste-fixa", "chave-de-teste-fixa "]) {
      const res = await built.app.inject({
        method: "GET", url: "/v1/charges", headers: { "x-api-key": key },
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it("/health continua público (sem chave)", async () => {
    const res = await built.app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
  });
});

describe("criação de cobrança — valores hostis", () => {
  let built: BuiltApp;
  beforeEach(() => { built = makeTestApp(); });
  afterEach(async () => { await built.app.close(); });

  async function create(body: Record<string, unknown>) {
    return built.app.inject({
      method: "POST", url: "/v1/charges",
      headers: authHeaders(), payload: body,
    });
  }

  it.each([
    ["zero", { amount_cents: 0 }],
    ["negativo", { amount_cents: -2590 }],
    ["float", { amount_cents: 25.9 }],
    ["string", { amount_cents: "2590" }],
    ["acima do teto", { amount_cents: 100_000_000_000 }],
    ["sem amount", {}],
  ])("amount_cents %s → 400", async (_label, body) => {
    const res = await create(body);
    expect(res.statusCode).toBe(400);
  });

  it.each([
    ["expira em 59s", { amount_cents: 100, expires_in_seconds: 59 }],
    ["expira em 31 dias", { amount_cents: 100, expires_in_seconds: 31 * 24 * 3600 }],
    ["descrição com 201 caracteres", { amount_cents: 100, description: "x".repeat(201) }],
    ["webhook ftp", { amount_cents: 100, webhook_url: "ftp://exemplo.com/hook" }],
    ["webhook javascript:", { amount_cents: 100, webhook_url: "javascript:alert(1)" }],
  ])("%s → 400", async (_label, body) => {
    const res = await create(body);
    expect(res.statusCode).toBe(400);
  });

  it("descrição com <script> é dado, não código: volta como JSON escapado", async () => {
    const res = await create({ amount_cents: 100, description: "<script>alert(1)</script>" });
    expect(res.statusCode).toBe(201);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.json().description).toBe("<script>alert(1)</script>");
    // A resposta é JSON (nunca text/html): o navegador não executa o
    // conteúdo como script. O valor volta intacto como dado.
  });

  it("campo desconhecido é ignorado (Zod descarta) e não quebra nada", async () => {
    const res = await create({ amount_cents: 100, status: "paid", paid_amount_cents: 999999 });
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe("pending");
    expect(res.json().paid_amount_cents).toBe(0);
  });

  it("__proto__ no corpo é rejeitado pelo parser JSON seguro (400) e não polui Object.prototype", async () => {
    const res = await built.app.inject({
      method: "POST", url: "/v1/charges",
      headers: authHeaders(),
      payload: JSON.parse('{"amount_cents":100,"__proto__":{"poluido":true}}') as Record<string, unknown>,
    });
    // O Fastify usa secure-json-parse: a chave `__proto__` é rejeitada
    // antes de chegar à rota — a requisição nem vira cobrança.
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validation_error");
    expect(({} as Record<string, unknown>).poluido).toBeUndefined();
  });

  it("JSON malformado → 400; corpo array → 400", async () => {
    const bad = await built.app.inject({
      method: "POST", url: "/v1/charges",
      headers: authHeaders(), payload: "{nao-json",
    });
    expect(bad.statusCode).toBe(400);
    const arr = await built.app.inject({
      method: "POST", url: "/v1/charges",
      headers: authHeaders(), payload: [{ amount_cents: 100 }],
    });
    expect(arr.statusCode).toBe(400);
  });

  it("payload acima de 256 KB → 413", async () => {
    const res = await create({ amount_cents: 100, description: "x".repeat(300 * 1024) });
    expect(res.statusCode).toBe(413);
  });
});

describe("webhook_url — SSRF disfarçado", () => {
  // [url, deve ser bloqueada?] — host real vale E credencial embutida
  // (userinfo) é bloqueada sempre desde 16/12/2026: vaza para o receiver
  // e disfarça o destino. "169.254.169.254:80@exemplo.com" agora bloqueia.
  it.each([
    ["http://169.254.169.254/latest/meta-data/", true],
    ["http://169.254.1.2/", true],
    ["http://2852039166/", true], // 169.254.169.254 em decimal
    ["http://0xa9.0xfe.0xa9.0xfe/", true], // em hex
    ["http://[::ffff:169.254.169.254]/", true],
    ["http://[::ffff:a9fe:a9fe]/", true],
    ["http://0.0.0.0/", true],
    ["http://0.1.2.3/", true],
    ["http://" + "user" + ":" + "pass" + "@169.254.169.254/", true], // userinfo não esconde o host
    ["http://exemplo.com@169.254.169.254/", true],
    ["http://" + "169.254.169.254" + ":" + "80" + "@exemplo.com/", true], // userinfo bloqueado
  ])("%s → bloqueada: %s", (url, blocked) => {
    expect(isBlockedWebhookUrl(url)).toBe(blocked);
  });

  it("a API rejeita webhook para metadata (400), mas aceita localhost por desenho", async () => {
    const built = makeTestApp();
    try {
      const blocked = await built.app.inject({
        method: "POST", url: "/v1/charges",
        headers: authHeaders(),
        payload: { amount_cents: 100, webhook_url: "http://169.254.169.254/hook" },
      });
      expect(blocked.statusCode).toBe(400);
      const local = await built.app.inject({
        method: "POST", url: "/v1/charges",
        headers: authHeaders(),
        payload: { amount_cents: 100, webhook_url: "http://localhost:4000/hook" },
      });
      expect(local.statusCode).toBe(201);
    } finally {
      await built.app.close();
    }
  });
});

describe("ciclo de vida — transições ilegais", () => {
  let built: BuiltApp;
  beforeEach(() => { built = makeTestApp(); });
  afterEach(async () => { await built.app.close(); });

  async function createCharge(amount = 2590) {
    const res = await built.app.inject({
      method: "POST", url: "/v1/charges",
      headers: authHeaders(), payload: { amount_cents: amount },
    });
    return res.json() as { id: string };
  }

  it("pagar duas vezes → 409 na segunda", async () => {
    const { id } = await createCharge();
    const first = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: {},
    });
    expect(first.statusCode).toBe(200);
    const second = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: {},
    });
    expect(second.statusCode).toBe(409);
  });

  it("pagar mais que o valor → 400; pagar parcial e estornar parcial → partially_refunded", async () => {
    const { id } = await createCharge(2590);
    const over = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: { amount_cents: 2591 },
    });
    expect(over.statusCode).toBe(400);
    const partial = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: { amount_cents: 1000 },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().paid_amount_cents).toBe(1000);
    const refund = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(), payload: { amount_cents: 400 },
    });
    expect(refund.statusCode).toBe(200);
    expect(refund.json().status).toBe("partially_refunded");
    expect(refund.json().refunded_amount_cents).toBe(400);
  });

  it("estornar mais que o pago → 400; segundo estorno que estoura → 400", async () => {
    const { id } = await createCharge(1000);
    await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: {},
    });
    const over = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(), payload: { amount_cents: 1001 },
    });
    expect(over.statusCode).toBe(400);
    const first = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(), payload: { amount_cents: 600 },
    });
    expect(first.statusCode).toBe(200);
    const second = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(), payload: { amount_cents: 500 },
    });
    expect(second.statusCode).toBe(400);
  });

  it("estornar cobrança pendente → 409; expirar cobrança paga → 409; pagar expirada → 409", async () => {
    const { id } = await createCharge();
    const refundPending = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(), payload: {},
    });
    expect(refundPending.statusCode).toBe(409);
    const expired = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/expire`,
      headers: authHeaders(), payload: {},
    });
    expect(expired.statusCode).toBe(200);
    const payExpired = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(), payload: {},
    });
    expect(payExpired.statusCode).toBe(409);
    const expireAgain = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}/expire`,
      headers: authHeaders(), payload: {},
    });
    expect(expireAgain.statusCode).toBe(409);
  });

  it("cobrança inexistente → 404 em pay/refund/expire/GET", async () => {
    for (const [method, url] of [
      ["POST", "/v1/charges/inexistente/simulate-pay"],
      ["POST", "/v1/charges/inexistente/simulate-refund"],
      ["POST", "/v1/charges/inexistente/expire"],
      ["GET", "/v1/charges/inexistente"],
    ] as const) {
      const res = await built.app.inject({ method, url, headers: authHeaders(), payload: {} });
      expect(res.statusCode).toBe(404);
    }
  });
});

describe("ids e listagem — injeção e limites", () => {
  let built: BuiltApp;
  beforeEach(() => { built = makeTestApp(); });
  afterEach(async () => { await built.app.close(); });

  it("SQL injection no id → 404, não vaza nada", async () => {
    const res = await built.app.inject({
      method: "GET",
      url: "/v1/charges/'%20OR%20'1'%3D'1",
      headers: authHeaders(),
    });
    expect(res.statusCode).toBe(404);
    const events = await built.app.inject({
      method: "GET",
      url: "/v1/events?charge_id=' OR '1'='1",
      headers: authHeaders(),
    });
    expect(events.statusCode).toBe(200);
    expect(events.json()).toEqual([]);
  });

  it("id com 65 caracteres → 400; id com ../ → 404", async () => {
    const long = await built.app.inject({
      method: "GET", url: `/v1/charges/${"a".repeat(65)}`,
      headers: authHeaders(),
    });
    expect(long.statusCode).toBe(400);
    const traversal = await built.app.inject({
      method: "GET", url: "/v1/charges/..%2F..%2Fetc%2Fpasswd",
      headers: authHeaders(),
    });
    expect([400, 404]).toContain(traversal.statusCode);
  });

  it.each([
    "/v1/charges?limit=0",
    "/v1/charges?limit=101",
    "/v1/charges?limit=-1",
    "/v1/charges?limit=abc",
    "/v1/charges?status=invalido",
    "/v1/events?limit=501",
    "/v1/webhooks?limit=0",
  ])("%s → 400", async (url) => {
    const res = await built.app.inject({ method: "GET", url, headers: authHeaders() });
    expect(res.statusCode).toBe(400);
  });

  it("retry de webhook com id não-numérico → 400; inexistente → 404", async () => {
    const bad = await built.app.inject({
      method: "POST", url: "/v1/webhooks/retry/abc",
      headers: authHeaders(), payload: {},
    });
    expect(bad.statusCode).toBe(400);
    const missing = await built.app.inject({
      method: "POST", url: "/v1/webhooks/retry/999999",
      headers: authHeaders(), payload: {},
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("BR Code — entradas hostis (unidade)", () => {
  const base = {
    pixKey: "chave-pix-teste",
    receiverName: "Loja Teste",
    receiverCity: "Belo Horizonte",
    amountCents: 2590,
    txid: "TXID123",
  };

  it.each([
    ["valor zero", { ...base, amountCents: 0 }],
    ["valor negativo", { ...base, amountCents: -100 }],
    ["valor float", { ...base, amountCents: 25.9 }],
    ["txid com hífen", { ...base, txid: "TX-ID-1" }],
    ["txid com espaço", { ...base, txid: "TX ID 1" }],
    ["txid com 26 caracteres", { ...base, txid: "A".repeat(26) }],
    ["chave vazia", { ...base, pixKey: "" }],
    ["chave com 78 caracteres", { ...base, pixKey: "k".repeat(78) }],
  ])("%s → buildBrCode lança", (_label, input) => {
    expect(() => buildBrCode(input)).toThrow();
  });

  it("payload adulterado (dígito do valor trocado) falha no CRC", () => {
    const payload = buildBrCode(base);
    const tampered = payload.replace("25.90", "99.90");
    expect(validateBrCode(tampered).valid).toBe(false);
    expect(validateBrCode(tampered).errors.join(" ")).toMatch(/CRC/i);
  });

  it("payload sem o campo 54 (valor) é inválido; payload truncado não decodifica", () => {
    const payload = buildBrCode(base);
    const fields = parseBrCode(payload);
    expect(fields.get("54")).toBe("25.90");
    const withoutAmount = payload.replace("540525.90", "");
    expect(validateBrCode(withoutAmount).valid).toBe(false);
    expect(() => parseBrCode(payload.slice(0, 20))).toThrow();
  });

  it("nome/cidade que viram vazio após normalização lançam erro", () => {
    expect(() => normalizeBrCodeText("!!!", 25)).toThrow();
    expect(() => normalizeBrCodeText("   ", 25)).toThrow();
  });

  it("nome com acento é normalizado para ASCII e o CRC continua válido", () => {
    const payload = buildBrCode({ ...base, receiverName: "João da Silva", receiverCity: "São Paulo" });
    expect(validateBrCode(payload).valid).toBe(true);
    expect(parseBrCode(payload).get("59")).toBe("JOAO DA SILVA");
  });
});

describe("rate limit — girar a chave não burla o limite", () => {
  it("301 requisições com chaves falsas diferentes → 429 (indexado pelo IP)", async () => {
    const built = makeTestApp({}, { disableRateLimit: false });
    try {
      let saw429 = false;
      for (let i = 0; i < 310; i++) {
        const res = await built.app.inject({
          method: "GET", url: "/v1/charges",
          headers: { "x-api-key": `chave-falsa-${i}` },
        });
        if (res.statusCode === 429) {
          saw429 = true;
          expect(res.headers["retry-after"]).toBeDefined();
          break;
        }
        expect(res.statusCode).toBe(401);
      }
      expect(saw429).toBe(true);
    } finally {
      await built.app.close();
    }
  });
});
