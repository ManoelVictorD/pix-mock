import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { validateBrCode } from "../src/brcode.js";
import { authHeaders, makeTestApp, waitFor, TEST_API_KEY } from "./helpers.js";

let built: BuiltApp;

beforeEach(() => {
  built = makeTestApp();
});

afterEach(async () => {
  await built.app.close();
});

async function createCharge(body: Record<string, unknown> = { amount_cents: 2590 }) {
  const res = await built.app.inject({
    method: "POST",
    url: "/v1/charges",
    headers: authHeaders(),
    payload: body,
  });
  return res;
}

describe("saúde e OpenAPI", () => {
  it("GET /health responde ok sem chave de API", async () => {
    const res = await built.app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
  });

  it("GET /openapi.json lista todas as rotas da API", async () => {
    const res = await built.app.inject({ method: "GET", url: "/openapi.json" });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    expect(spec.openapi).toMatch(/^3\.1/);
    for (const path of [
      "/v1/charges",
      "/v1/charges/{id}",
      "/v1/charges/{id}/simulate-pay",
      "/v1/charges/{id}/simulate-refund",
      "/v1/charges/{id}/expire",
      "/v1/webhooks/retry/{id}",
      "/health",
    ]) {
      expect(spec.paths, `rota ${path} ausente no OpenAPI`).toHaveProperty(path);
    }
    expect(spec.paths["/v1/charges"].post.requestBody).toBeDefined();
  });

  it("GET /panel/ serve o painel web", async () => {
    const res = await built.app.inject({ method: "GET", url: "/panel/" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.body).toContain("pix-mock");
  });
});

describe("autenticação", () => {
  it("sem X-Api-Key -> 401", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/v1/charges",
      payload: { amount_cents: 100 },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe("unauthorized");
  });

  it("chave errada -> 401", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/v1/charges",
      headers: { "x-api-key": "chave-errada" },
      payload: { amount_cents: 100 },
    });
    expect(res.statusCode).toBe(401);
  });

  it("chave correta -> passa", async () => {
    const res = await createCharge();
    expect(res.statusCode).toBe(201);
  });
});

describe("criação de cobrança", () => {
  it("cria cobrança com BR Code válido e QR", async () => {
    const res = await createCharge({ amount_cents: 2590, description: "Pedido #1234" });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.id).toMatch(/^PM[A-F0-9]{23}$/);
    expect(body.status).toBe("pending");
    expect(body.amount_cents).toBe(2590);
    expect(validateBrCode(body.brcode).valid).toBe(true);
    expect(body.brcode).toContain("25.90");
    expect(body.qr_png_url).toMatch(/\/v1\/charges\/.+\/qr\.png$/);
    expect(body.qr_svg_url).toMatch(/\/v1\/charges\/.+\/qr\.svg$/);
    expect(new Date(body.expires_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("valor negativo -> 400", async () => {
    const res = await createCharge({ amount_cents: -100 });
    expect(res.statusCode).toBe(400);
  });

  it("valor zero -> 400", async () => {
    const res = await createCharge({ amount_cents: 0 });
    expect(res.statusCode).toBe(400);
  });

  it("valor não-inteiro -> 400", async () => {
    const res = await createCharge({ amount_cents: 25.9 });
    expect(res.statusCode).toBe(400);
  });

  it("webhook_url inválida -> 400", async () => {
    const res = await createCharge({ amount_cents: 100, webhook_url: "ftp://exemplo.com/hook" });
    expect(res.statusCode).toBe(400);
  });

  it("expires_in_seconds fora do intervalo -> 400", async () => {
    const res = await createCharge({ amount_cents: 100, expires_in_seconds: 10 });
    expect(res.statusCode).toBe(400);
  });

  it("QR PNG e SVG são servidos para a cobrança criada", async () => {
    const created = await createCharge();
    const id = created.json().id as string;
    const png = await built.app.inject({
      method: "GET",
      url: `/v1/charges/${id}/qr.png`,
      headers: { "x-api-key": TEST_API_KEY },
    });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.body.length).toBeGreaterThan(100);
    const svg = await built.app.inject({
      method: "GET",
      url: `/v1/charges/${id}/qr.svg`,
      headers: { "x-api-key": TEST_API_KEY },
    });
    expect(svg.statusCode).toBe(200);
    expect(svg.headers["content-type"]).toMatch(/image\/svg\+xml/);
    expect(svg.body).toContain("<svg");
  });
});

describe("ciclo de vida", () => {
  it("criar -> consultar -> simular pagamento -> eventos registrados", async () => {
    const created = await createCharge({ amount_cents: 5000 });
    const id = created.json().id as string;

    const paid = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(),
      payload: {},
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().status).toBe("paid");
    expect(paid.json().paid_amount_cents).toBe(5000);
    expect(paid.json().paid_at).not.toBeNull();

    const detail = await built.app.inject({
      method: "GET",
      url: `/v1/charges/${id}`,
      headers: authHeaders(),
    });
    const types = detail.json().events.map((e: { type: string }) => e.type);
    expect(types).toEqual(["charge.created", "charge.paid"]);
  });

  it("estorno parcial e depois total", async () => {
    const created = await createCharge({ amount_cents: 10000 });
    const id = created.json().id as string;
    await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(),
      payload: {},
    });
    const partial = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(),
      payload: { amount_cents: 4000, reason: "cliente desistiu de parte" },
    });
    expect(partial.json().status).toBe("partially_refunded");
    expect(partial.json().refunded_amount_cents).toBe(4000);
    const full = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(),
      payload: {},
    });
    expect(full.json().status).toBe("refunded");
    expect(full.json().refunded_amount_cents).toBe(10000);
  });

  it("estorno maior que o pago -> 400", async () => {
    const created = await createCharge({ amount_cents: 1000 });
    const id = created.json().id as string;
    await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(),
      payload: {},
    });
    const res = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(),
      payload: { amount_cents: 2000 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("expirar cobrança pendente", async () => {
    const created = await createCharge();
    const id = created.json().id as string;
    const res = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/expire`,
      headers: authHeaders(),
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("expired");
  });

  it("pagar cobrança expirada -> 409", async () => {
    const created = await createCharge();
    const id = created.json().id as string;
    await built.app.inject({ method: "POST", url: `/v1/charges/${id}/expire`, headers: authHeaders(), payload: {} });
    const res = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(),
      payload: {},
    });
    expect(res.statusCode).toBe(409);
  });

  it("estornar cobrança pendente -> 409", async () => {
    const created = await createCharge();
    const id = created.json().id as string;
    const res = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-refund`,
      headers: authHeaders(),
      payload: {},
    });
    expect(res.statusCode).toBe(409);
  });

  it("consultar cobrança inexistente -> 404", async () => {
    const res = await built.app.inject({
      method: "GET",
      url: "/v1/charges/PMINEXISTENTE123",
      headers: authHeaders(),
    });
    expect(res.statusCode).toBe(404);
  });

  it("listar cobranças com filtro por status", async () => {
    await createCharge({ amount_cents: 100 });
    await createCharge({ amount_cents: 200 });
    const paid = await createCharge({ amount_cents: 300 });
    const paidId = paid.json().id as string;
    await built.app.inject({
      method: "POST",
      url: `/v1/charges/${paidId}/simulate-pay`,
      headers: authHeaders(),
      payload: {},
    });
    const listPaid = await built.app.inject({
      method: "GET",
      url: "/v1/charges?status=paid",
      headers: authHeaders(),
    });
    expect(listPaid.json()).toHaveLength(1);
    const listAll = await built.app.inject({
      method: "GET",
      url: "/v1/charges",
      headers: authHeaders(),
    });
    expect(listAll.json()).toHaveLength(3);
  });
});

describe("webhook ponta a ponta via API", () => {
  it("pagamento dispara webhook assinado para o receptor local", async () => {
    const received: { signature: string; body: string }[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        received.push({ signature: String(req.headers["x-pix-mock-signature"]), body });
        res.writeHead(200).end("ok");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const created = await createCharge({
        amount_cents: 1500,
        webhook_url: `http://127.0.0.1:${port}/hook`,
      });
      const id = created.json().id as string;
      await built.app.inject({
        method: "POST",
        url: `/v1/charges/${id}/simulate-pay`,
        headers: authHeaders(),
        payload: {},
      });
      // Espera o evento pago chegar AO SERVIDOR e TODAS as entregas da
      // cobrança estarem "delivered" no banco (charge.created também).
      // Esperar só o array `received` não basta: há uma janela entre o
      // servidor receber e o dispatcher marcar como entregue no banco.
      await waitFor(async () => {
        const paid =
          received.filter((r) => JSON.parse(r.body).event === "charge.paid").length === 1;
        if (!paid) return false;
        const res = await built.app.inject({
          method: "GET",
          url: `/v1/webhooks?charge_id=${id}`,
          headers: authHeaders(),
        });
        const list = res.json() as { status: string }[];
        return list.length > 0 && list.every((d) => d.status === "delivered");
      });
      const paidEvents = received.filter((r) => JSON.parse(r.body).event === "charge.paid");
      expect(paidEvents).toHaveLength(1);
      const deliveries = await built.app.inject({
        method: "GET",
        url: `/v1/webhooks?charge_id=${id}`,
        headers: authHeaders(),
      });
      expect(deliveries.json().every((d: { status: string }) => d.status === "delivered")).toBe(true);
    } finally {
      server.close();
    }
  });

  it("webhook que falha vai para a DLQ e pode ser reenviado pela API", async () => {
    await createCharge({
      amount_cents: 1500,
      webhook_url: "http://127.0.0.1:9/inexistente",
    });
    // charge.created esgota as tentativas (retry com backoff)
    await waitFor(async () => {
      const r = await built.app.inject({ method: "GET", url: "/v1/dlq", headers: authHeaders() });
      return (r.json() as unknown[]).length >= 1;
    });
    const dlq = await built.app.inject({
      method: "GET",
      url: "/v1/dlq",
      headers: authHeaders(),
    });
    expect(dlq.json().length).toBeGreaterThanOrEqual(1);
    const deliveryId = dlq.json()[0].webhook_id as number;
    const retry = await built.app.inject({
      method: "POST",
      url: `/v1/webhooks/retry/${deliveryId}`,
      headers: authHeaders(),
      payload: {},
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().status).toBe("pending");
  });
});

describe("rate limit", () => {
  it("POST /v1/charges além de 2/min com a mesma chave -> 429 com Retry-After", async () => {
    await built.app.close();
    built = makeTestApp(
      { PIX_MOCK_RATE_LIMIT_MAX: "2", PIX_MOCK_RATE_LIMIT_WINDOW_MS: "60000" },
      { disableRateLimit: false },
    );
    expect((await createCharge({ amount_cents: 100 })).statusCode).toBe(201);
    expect((await createCharge({ amount_cents: 100 })).statusCode).toBe(201);
    const limited = await createCharge({ amount_cents: 100 });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect(limited.json().error).toBe("rate_limited");
  });
});

describe("camadas adicionais de segurança", () => {
  it("respostas carregam security headers (CSP restritiva)", async () => {
    const res = await built.app.inject({ method: "GET", url: "/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["strict-transport-security"]).toBeTruthy();
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    const csp = String(res.headers["content-security-policy"] ?? "");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("simulate-pay com valor acima do máximo -> 400", async () => {
    const charge = await createCharge({ amount_cents: 100 });
    const id = (charge.json() as { id: string }).id;
    const res = await built.app.inject({
      method: "POST",
      url: `/v1/charges/${id}/simulate-pay`,
      headers: authHeaders(),
      payload: { amount_cents: 100_000_000_000 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("charge id com mais de 64 caracteres -> 400", async () => {
    const res = await built.app.inject({
      method: "GET",
      url: `/v1/charges/${"P".repeat(65)}`,
      headers: authHeaders(),
    });
    expect(res.statusCode).toBe(400);
  });
});
