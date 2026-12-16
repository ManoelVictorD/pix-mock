import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Bloqueio SSRF completo (B10, elevação 16/12/2026) para webhook_url do mock:
 * esquema http/https, sem credencial embutida, hostnames de metadata,
 * faixas reservadas/CGNAT/multicast/TEST-NET, allowlist opcional e modo
 * estrito opcional (loopback/RFC1918) — ver WebhookSsrfPolicy.
 *
 * O mock existe para POSTar em receivers locais do desenvolvedor, então
 * localhost e RFC1918 continuam permitidos por desenho. O que é bloqueado:
 * endereços de metadata/link-local (169.254.0.0/16 — inclui o endpoint de
 * metadata de nuvem 169.254.169.254) e 0.0.0.0/8 (este host). O controle
 * principal continua sendo a X-Api-Key; isto é defesa em profundidade
 * contra SSRF via webhook_url.
 *
 * `new URL()` normaliza o host (formas decimais/hex de IPv4 viram o IP
 * canônico), então `isIP` enxerga o endereço real mesmo com truques de
 * encoding. IPv6 mapeado (::ffff:a.b.c.d) é desempacotado antes do teste.
 */
function expandIpv6(host: string): number[] | null {
  let h = host.toLowerCase();
  // IPv4 pontilhado no fim (::ffff:169.254.169.254) vira dois grupos hex.
  const v4 = h.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n > 255)) return null;
    h = h.slice(0, v4.index) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = h.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  const nums = groups.map((g) => Number.parseInt(g, 16));
  return nums.some((n) => Number.isNaN(n) || n > 0xffff) ? null : nums;
}

export interface WebhookSsrfPolicy {
  /**
   * Allowlist de destinos (host, *.dominio, host:porta ou IP). Quando
   * não-vazia, SÓ destinos da lista são aceitos — inclusive em redirects.
   * Allowlist nunca libera metadata/link-local/reservado.
   */
  allowlist?: readonly string[];
  /**
   * Modo estrito (exposição além do loopback): bloqueia também loopback,
   * RFC1918 e unique-local, salvo destino explicitamente allowlisted.
   * Padrão desligado porque o mock existe para POSTar no receiver local
   * do desenvolvedor — ligar via PIX_MOCK_WEBHOOK_STRICT_SSRF=1.
   */
  strict?: boolean;
}

const BLOCKED_HOSTNAMES = new Set([
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "instance-data-compute",
]);

function normalizeHost(host: string): string {
  let h = host.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (h.endsWith(".")) h = h.slice(0, -1); // trailing dot não disfarça
  return h;
}

/** Valida/normaliza entradas da allowlist; entrada inválida = erro (boot). */
export function parseWebhookAllowlist(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const entries = raw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (entries.length > 100) throw new Error("PIX_MOCK_WEBHOOK_ALLOWLIST: máximo de 100 destinos");
  for (const entry of entries) {
    const hostPort = entry.replace(/^\*\./, "");
    const m = hostPort.match(/^(.+?)(?::(\d{1,5}))?$/);
    const host = m ? normalizeHost(m[1]) : "";
    const port = m?.[2] ? Number(m[2]) : null;
    const hostOk =
      isIP(host) !== 0 ||
      (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(host) && host.length <= 253);
    if (!hostOk || (port !== null && (port < 1 || port > 65535)) || entry.includes("/") || entry.includes("@")) {
      throw new Error(`PIX_MOCK_WEBHOOK_ALLOWLIST inválida: "${entry}" (use host, *.dominio ou host:porta)`);
    }
  }
  return entries;
}

export function isAllowlistedWebhookUrl(rawUrl: string, allowlist: readonly string[] = []): boolean {
  let url: URL;
  try { url = new URL(rawUrl); } catch { return false; }
  const host = normalizeHost(url.hostname);
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  return allowlist.some((entry) => {
    const wildcard = entry.startsWith("*.");
    const hostPort = wildcard ? entry.slice(2) : entry;
    const m = hostPort.match(/^(.+?)(?::(\d{1,5}))?$/);
    if (!m) return false;
    const entryHost = normalizeHost(m[1]);
    if (m[2] && Number(m[2]) !== port) return false;
    return wildcard ? host.endsWith(`.${entryHost}`) : host === entryHost;
  });
}

function isAlwaysBlockedIpv4(a: number, b: number, c: number): boolean {
  return (
    a === 0 || // 0.0.0.0/8 "este host"
    (a === 169 && b === 254) || // link-local / metadata de nuvem
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF special
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 192 && b === 88 && c === 99) || // 6to4 relay (deprecado)
    a >= 224 // multicast 224/4 + reservado 240/4 + broadcast
  );
}

function isPrivateOrLoopbackIpv4(a: number, b: number): boolean {
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function ipv4Verdict(a: number, b: number, c: number, strict: boolean, allowlisted: boolean): boolean {
  if (isAlwaysBlockedIpv4(a, b, c)) return true;
  if (strict && !allowlisted && isPrivateOrLoopbackIpv4(a, b)) return true;
  return false;
}

export function isBlockedWebhookUrl(rawUrl: string, policy: WebhookSsrfPolicy = {}): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return true; // URL inválida: falha fechada.
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  // Credencial embutida (user:pass@host) nunca: vaza para o receiver e
  // disfarça o destino real em logs/painel.
  if (url.username || url.password) return true;
  const host = normalizeHost(url.hostname);
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".metadata.google.internal")) return true;
  const allowlist = policy.allowlist ?? [];
  const allowlisted = allowlist.length > 0 && isAllowlistedWebhookUrl(rawUrl, allowlist);
  if (allowlist.length > 0 && !allowlisted) return true;
  const strict = policy.strict === true;
  if (host === "localhost" || host.endsWith(".localhost")) {
    return strict && !allowlisted;
  }
  if (isIP(host) === 4) {
    const [a, b, c] = host.split(".").map(Number);
    return ipv4Verdict(a, b, c, strict, allowlisted);
  }
  if (isIP(host) === 6) {
    const g = expandIpv6(host);
    if (!g) return true;
    if (g.every((n) => n === 0)) return true; // :: não especificado
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((g[0] & 0xfe00) === 0xfc00) {
      // fc00::/7 unique-local (inclui fd00:ec2::254, metadata IPv6 da AWS):
      // bloqueado sempre, allowlist não libera.
      return true;
    }
    if ((g[0] & 0xff00) === 0xff00) return true; // multicast ff00::/8
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentação
    const isLoopback = g.slice(0, 7).every((n) => n === 0) && g[7] === 1;
    if (isLoopback) return strict && !allowlisted; // ::1 receiver local
    // Formas traduzidas com IPv4 embutido nos últimos 32 bits:
    // ::ffff:0:0/96 (mapeado), ::ffff:0:xxxx (traduzido), 64:ff9b::/96 e
    // 64:ff9b:1::/48 (NAT64) — o IPv4 embutido passa pelo mesmo teste.
    const embedded =
      (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) ||
      (g.slice(0, 4).every((n) => n === 0) && g[4] === 0xffff && g[5] === 0) ||
      (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)) ||
      (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1);
    if (embedded) return ipv4Verdict(g[6] >> 8, g[6] & 0xff, g[7] >> 8, strict, allowlisted);
  }
  return false;
}

export type DnsLookupFn = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const defaultLookup: DnsLookupFn = (hostname) => dnsLookup(hostname, { all: true });

/** Um endereço já resolvido é bloqueado quando cai nas faixas proibidas. */
export function isBlockedResolvedAddress(address: string, policy: WebhookSsrfPolicy = {}): boolean {
  const url = address.includes(":") ? `http://[${address}]/` : `http://${address}/`;
  // Allowlist é por hostname da URL original; endereço resolvido é julgado
  // pelas faixas (estrito sem isenção de allowlist aqui seria falso positivo
  // para receiver local allowlisted — quem chama passa a política já
  // resolvida; ver webhookHostVerdict).
  return isBlockedWebhookUrl(url, { strict: policy.strict, allowlist: [] });
}

export type WebhookHostVerdict = "ok" | "blocked" | "unresolved";

/**
 * Veredito de DNS na entrega (defesa em profundidade — A21 11/12/2026,
 * endurecido 16/12/2026): resolve o hostname e testa CADA endereço.
 * Falha/timeout/resposta vazia = "unresolved" (fail-closed: NÃO busca;
 * o dispatcher trata como falha retentável, não como entrega). Antes era
 * fail-open documentado — um DNS instável não pode virar passe livre
 * para rebinding. Residual conhecido (TOCTOU): o fetch resolve de novo;
 * fixar o IP quebraria SNI/certificado/virtual-hosting, então a defesa
 * é fail-closed + revalidação por salto + allowlist/modo estrito.
 */
export async function webhookHostVerdict(
  hostname: string,
  lookup: DnsLookupFn = defaultLookup,
  dnsTimeoutMs = 3000,
  policy: WebhookSsrfPolicy = {},
  allowlisted = false,
): Promise<WebhookHostVerdict> {
  const host = normalizeHost(hostname);
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".metadata.google.internal")) return "blocked";
  if (host === "localhost" || host.endsWith(".localhost")) {
    return policy.strict && !allowlisted ? "blocked" : "ok";
  }
  if (isIP(host) !== 0) {
    const url = host.includes(":") ? `http://[${host}]/` : `http://${host}/`;
    return isBlockedWebhookUrl(url, { strict: policy.strict, allowlist: allowlisted ? [host] : [] })
      ? "blocked"
      : "ok";
  }
  let addresses: { address: string; family: number }[];
  try {
    const promise = lookup(host);
    promise.catch(() => undefined); // rejeição tardia não vira unhandledRejection
    addresses = await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error("tempo de resolução DNS esgotado")), dnsTimeoutMs),
      ),
    ]);
  } catch {
    return "unresolved";
  }
  if (!addresses.length) return "unresolved";
  const blocked = addresses.some(({ address }) => {
    const url = address.includes(":") ? `http://[${address}]/` : `http://${address}/`;
    return isBlockedWebhookUrl(url, { strict: policy.strict, allowlist: allowlisted ? [address] : [] });
  });
  return blocked ? "blocked" : "ok";
}

/** Compatibilidade: true quando bloqueado OU não resolvido (fail-closed). */
export async function webhookHostResolvesToBlocked(
  hostname: string,
  lookup: DnsLookupFn = defaultLookup,
  dnsTimeoutMs = 3000,
  policy: WebhookSsrfPolicy = {},
): Promise<boolean> {
  return (await webhookHostVerdict(hostname, lookup, dnsTimeoutMs, policy)) !== "ok";
}
