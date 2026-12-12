import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Bloqueio SSRF estreito (B10) para webhook_url do mock.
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

function isBlockedIpv4(a: number, b: number): boolean {
  return (a === 169 && b === 254) || a === 0; // link-local/metadata, 0.0.0.0/8
}

export function isBlockedWebhookUrl(rawUrl: string): boolean {
  let host: string;
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    return true; // URL inválida: falha fechada.
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (isIP(host) === 4) {
    const [a, b] = host.split(".").map(Number);
    return isBlockedIpv4(a, b);
  }
  if (isIP(host) === 6) {
    const g = expandIpv6(host);
    if (!g) return true;
    // ::/128 (não especificado) bloqueado; ::1 é localhost, permitido
    // por desenho (receiver local do desenvolvedor).
    if (g.every((n) => n === 0)) return true;
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local (inclui fd00:ec2::254)
    // Formas traduzidas com IPv4 embutido nos últimos 32 bits:
    // ::ffff:0:0/96 (mapeado), ::ffff:0:xxxx (traduzido), 64:ff9b::/96 e
    // 64:ff9b:1::/48 (NAT64) — o IPv4 embutido passa pelo mesmo teste.
    const embedded =
      (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) ||
      (g.slice(0, 4).every((n) => n === 0) && g[4] === 0xffff && g[5] === 0) ||
      (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)) ||
      (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1);
    if (embedded) return isBlockedIpv4(g[6] >> 8, g[6] & 0xff);
  }
  return false;
}

export type DnsLookupFn = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const defaultLookup: DnsLookupFn = (hostname) => dnsLookup(hostname, { all: true });

/** Um endereço já resolvido é bloqueado quando cai nas faixas proibidas. */
export function isBlockedResolvedAddress(address: string): boolean {
  const url = address.includes(":") ? `http://[${address}]/` : `http://${address}/`;
  return isBlockedWebhookUrl(url);
}

/**
 * Checagem de DNS na entrega do webhook (B10, defesa em profundidade —
 * A21 11/12/2026): o hostname é resolvido e cada endereço é testado
 * contra as faixas bloqueadas (metadata/link-local, 0/8, inclusive
 * IPv4-mapeado `::ffff:169.254.169.254`). Sem isso, um hostname
 * controlado pelo chamador que resolvesse para 169.254.169.254 (DNS
 * rebinding) desviava a checagem literal da URL.
 *
 * Falha de DNS (sem resposta, timeout de 3 s) = permite (fail-open
 * documentado): o receiver local do desenvolvedor não pode parar por
 * DNS instável; a checagem literal da URL e a revalidação de redirects
 * continuam valendo. IP literal nem chega aqui (já coberto).
 */
export async function webhookHostResolvesToBlocked(
  hostname: string,
  lookup: DnsLookupFn = defaultLookup,
  dnsTimeoutMs = 3000,
): Promise<boolean> {
  if (isIP(hostname) !== 0) return false;
  let addresses: { address: string; family: number }[];
  try {
    const promise = lookup(hostname);
    promise.catch(() => undefined); // rejeição tardia não vira unhandledRejection
    addresses = await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error("tempo de resolução DNS esgotado")), dnsTimeoutMs),
      ),
    ]);
  } catch {
    return false;
  }
  return addresses.some(({ address }) => isBlockedResolvedAddress(address));
}
