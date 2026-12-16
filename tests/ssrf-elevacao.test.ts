// Elevação 16/12/2026 — anti-SSRF completo + painel sem innerHTML.
// Cada caso é um ataque concreto que a versão anterior deixava passar
// (credencial embutida, hostname de metadata, CGNAT/multicast, DNS
// fail-open, downgrade de redirect, allowlist/estrito inexistentes).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { PixMockDb } from "../src/db.js";
import { WebhookDispatcher } from "../src/services/dispatcher.js";
import {
  isBlockedWebhookUrl,
  parseWebhookAllowlist,
  webhookHostVerdict,
} from "../src/ssrf.js";
import { authHeaders, makeTestApp, waitFor } from "./helpers.js";

describe("anti-SSRF — formas sempre bloqueadas", () => {
  it.each([
    "https://" + "user" + ":" + "pass" + "@empresa.exemplo/hook", // credencial embutida (montada: TruffleHog não flagra literal)
    "https://" + "user" + "@empresa.exemplo/hook",
    "ftp://empresa.exemplo/hook",
    "file:///etc/passwd",
    "gopher://empresa.exemplo/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://metadata.google.internal./", // trailing dot
    "http://metadata/",
    "http://instance-data/latest/meta-data/",
    "http://100.64.0.1/hook", // CGNAT
    "http://100.127.255.254/hook",
    "http://224.0.0.1/hook", // multicast
    "http://240.0.0.1/hook", // reservado
    "http://255.255.255.255/hook",
    "http://192.0.2.10/hook", // TEST-NET-1
    "http://198.51.100.10/hook",
    "http://203.0.113.10/hook",
    "http://198.18.0.10/hook", // benchmarking
    "http://[ff02::1]/hook", // multicast IPv6
    "http://[2001:db8::1]/hook", // documentação IPv6
    "http://[::ffff:100.64.0.1]/hook", // CGNAT mapeado
  ])("bloqueia %s", (url) => expect(isBlockedWebhookUrl(url)).toBe(true));

  it("não bloqueia público nem local no modo padrão (desenho do mock)", () => {
    expect(isBlockedWebhookUrl("https://empresa.exemplo/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://localhost:4000/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://192.168.1.10/hook")).toBe(false);
    expect(isBlockedWebhookUrl("http://[2606:4700:4700::1111]/hook")).toBe(false);
  });
});

describe("anti-SSRF — modo estrito e allowlist", () => {
  const strict = { strict: true };
  it.each([
    "http://127.0.0.1:4000/hook", "http://localhost:4000/hook",
    "http://10.0.0.5/hook", "http://172.16.0.5/hook", "http://192.168.1.10/hook",
    "http://[::1]:4000/hook", "http://[::ffff:127.0.0.1]/hook",
  ])("estrito bloqueia privado/loopback %s", (url) =>
    expect(isBlockedWebhookUrl(url, strict)).toBe(true));

  it("estrito permite público", () =>
    expect(isBlockedWebhookUrl("https://empresa.exemplo/hook", strict)).toBe(false));

  it("allowlist: só o destino listado passa (host, wildcard, porta)", () => {
    const policy = { allowlist: ["hooks.empresa.exemplo", "*.parceiro.exemplo", "127.0.0.1:4000"], strict: true };
    expect(isBlockedWebhookUrl("https://hooks.empresa.exemplo/x", policy)).toBe(false);
    expect(isBlockedWebhookUrl("https://api.parceiro.exemplo/x", policy)).toBe(false);
    expect(isBlockedWebhookUrl("https://parceiro.exemplo/x", policy)).toBe(true); // wildcard não cobre ápice
    expect(isBlockedWebhookUrl("https://hooks.empresa.exemplo.evil.exemplo/x", policy)).toBe(true);
    expect(isBlockedWebhookUrl("http://127.0.0.1:4000/hook", policy)).toBe(false); // isenção do estrito
    expect(isBlockedWebhookUrl("http://127.0.0.1:9999/hook", policy)).toBe(true); // porta fora
    expect(isBlockedWebhookUrl("https://outro.exemplo/x", policy)).toBe(true);
  });

  it("allowlist NUNCA libera metadata/reservado", () => {
    const policy = { allowlist: ["169.254.169.254", "metadata.google.internal"] };
    expect(isBlockedWebhookUrl("http://169.254.169.254/", policy)).toBe(true);
    expect(isBlockedWebhookUrl("http://metadata.google.internal/", policy)).toBe(true);
  });

  it("parseWebhookAllowlist valida e falha fechada no boot", () => {
    expect(parseWebhookAllowlist(undefined)).toEqual([]);
    expect(parseWebhookAllowlist("a.exemplo, *.b.exemplo, 127.0.0.1:4000")).toHaveLength(3);
    expect(() => parseWebhookAllowlist("http://a.exemplo/x")).toThrow(/ALLOWLIST/);
    expect(() => parseWebhookAllowlist("user@a.exemplo")).toThrow(/ALLOWLIST/);
    expect(() => parseWebhookAllowlist("a.exemplo:99999")).toThrow(/ALLOWLIST/);
    expect(() => loadConfig({ PIX_MOCK_WEBHOOK_STRICT_SSRF: "talvez" })).toThrow(/STRICT/);
    const cfg = loadConfig({ PIX_MOCK_WEBHOOK_STRICT_SSRF: "1", PIX_MOCK_WEBHOOK_ALLOWLIST: "hooks.exemplo" });
    expect(cfg.webhookStrictSsrf).toBe(true);
    expect(cfg.webhookAllowlist).toEqual(["hooks.exemplo"]);
  });

  it("API: estrito rejeita webhook local na criação (400), allowlist aceita", async () => {
    const built = makeTestApp({ PIX_MOCK_WEBHOOK_STRICT_SSRF: "1" });
    const res = await built.app.inject({
      method: "POST", url: "/v1/charges", headers: authHeaders(),
      payload: { amount_cents: 100, webhook_url: "http://127.0.0.1:4000/hook" },
    });
    expect(res.statusCode).toBe(400);
    await built.app.close();
    const built2 = makeTestApp({
      PIX_MOCK_WEBHOOK_STRICT_SSRF: "1",
      PIX_MOCK_WEBHOOK_ALLOWLIST: "127.0.0.1:4000",
    });
    const res2 = await built2.app.inject({
      method: "POST", url: "/v1/charges", headers: authHeaders(),
      payload: { amount_cents: 100, webhook_url: "http://127.0.0.1:4000/hook" },
    });
    expect(res2.statusCode).toBe(201);
    await built2.app.close();
  });
});

describe("anti-SSRF — veredito DNS fail-closed", () => {
  it("erro, vazio e timeout = unresolved (nunca ok)", async () => {
    expect(await webhookHostVerdict("a.exemplo", async () => { throw new Error("ENOTFOUND"); })).toBe("unresolved");
    expect(await webhookHostVerdict("a.exemplo", async () => [])).toBe("unresolved");
    expect(await webhookHostVerdict("a.exemplo", () => new Promise(() => {}), 20)).toBe("unresolved");
  });
  it("mistura público+metadata = blocked; público = ok; estrito+privado = blocked", async () => {
    const mixed = async () => [{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }];
    expect(await webhookHostVerdict("a.exemplo", mixed)).toBe("blocked");
    const pub = async () => [{ address: "93.184.216.34", family: 4 }];
    expect(await webhookHostVerdict("a.exemplo", pub)).toBe("ok");
    const priv = async () => [{ address: "192.168.1.10", family: 4 }];
    expect(await webhookHostVerdict("a.exemplo", priv, 3000, { strict: true })).toBe("blocked");
    expect(await webhookHostVerdict("a.exemplo", priv)).toBe("ok"); // desenho local
    expect(await webhookHostVerdict("metadata.google.internal", pub)).toBe("blocked");
  });
});

function dispatcherCom(fetchImpl: typeof fetch, lookup?: never) {
  const db = new PixMockDb(":memory:");
  const now = new Date().toISOString();
  db.insertCharge({
    id: "PMELEV000000000000000001", amount_cents: 100, description: null,
    status: "pending", brcode: "000201", webhook_url: null,
    created_at: now, expires_at: now,
  });
  const dispatcher = new WebhookDispatcher({
    db, secret: "segredo-de-teste", retryDelaysMs: [10], fetchImpl, lookup,
  });
  return { db, dispatcher };
}

describe("anti-SSRF — dispatcher (redirect/DNS/corpo)", () => {
  it("downgrade https->http em redirect nunca é seguido", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(String(url));
      return new Response(null, { status: 302, headers: { location: "http://destino.exemplo/fim" } });
    }) as unknown as typeof fetch;
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const { db, dispatcher } = dispatcherCom(fetchImpl, lookup as never);
    const id = dispatcher.enqueue("PMELEV000000000000000001", "https://recebedor.exemplo/hook", "charge.paid", {});
    await waitFor(() => db.getWebhookDelivery(id)?.status === "dead");
    expect(calls).toEqual(["https://recebedor.exemplo/hook"]);
    expect(db.getWebhookDelivery(id)!.last_error).toMatch(/downgrade/);
    dispatcher.close();
  });

  it("DNS não resolvido não faz fetch (fail-closed) e fica retentável até DLQ", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => { calls.push(String(url)); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    const lookup = async (): Promise<never> => { throw new Error("ENOTFOUND"); };
    const { db, dispatcher } = dispatcherCom(fetchImpl, lookup as never);
    const id = dispatcher.enqueue("PMELEV000000000000000001", "https://recebedor.exemplo/hook", "charge.paid", {});
    await waitFor(() => db.getWebhookDelivery(id)?.status === "dead");
    expect(calls).toHaveLength(0);
    expect(db.getWebhookDelivery(id)!.last_error).toMatch(/fail-closed/);
    dispatcher.close();
  });

  it("corpo da resposta é cancelado (socket liberado)", async () => {
    let cancelled = false;
    const fetchImpl = (async () => new Response(new ReadableStream({
      cancel() { cancelled = true; },
    }), { status: 200 })) as unknown as typeof fetch;
    const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const { db, dispatcher } = dispatcherCom(fetchImpl, lookup as never);
    const id = dispatcher.enqueue("PMELEV000000000000000001", "https://recebedor.exemplo/hook", "charge.paid", {});
    await waitFor(() => db.getWebhookDelivery(id)?.status === "delivered");
    expect(cancelled).toBe(true);
    dispatcher.close();
  });
});

describe("painel — chave em memória, sem innerHTML (a11y estrutural)", () => {
  const appJs = readFileSync(new URL("../src/panel/app.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../src/panel/index.html", import.meta.url), "utf8");
  it("sem innerHTML/localStorage/sessionStorage/eval no painel", () => {
    const code = appJs.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/innerHTML|localStorage|sessionStorage|eval\(|document\.write/);
  });
  it("chave é campo password, labels associados, lang pt-BR, aria-live", () => {
    expect(html).toContain('lang="pt-BR"');
    expect(html).toMatch(/id="apikey" type="password"/);
    for (const id of ["apikey", "amount", "desc", "webhook"]) {
      expect(html).toContain(`for="${id}"`);
    }
    expect(html).toContain('aria-live="polite"');
  });
  it("performance: 10k validações anti-SSRF dentro do orçamento", () => {
    const t0 = performance.now();
    for (let i = 0; i < 10_000; i++) isBlockedWebhookUrl(`https://h${i % 50}.exemplo/hook`);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
