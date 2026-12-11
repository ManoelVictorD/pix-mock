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
export function isBlockedWebhookUrl(rawUrl: string): boolean {
  let host: string;
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    return true; // URL inválida: falha fechada.
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host.startsWith("::ffff:")) {
    const rest = host.slice("::ffff:".length);
    if (rest.includes(":")) {
      // Forma canônica comprimida ::ffff:a9fe:a9fe — cada grupo hex são 2 bytes.
      const parts = rest.split(":");
      const bytes = parts.flatMap((p) => {
        const n = Number.parseInt(p, 16);
        return [n >> 8, n & 0xff];
      });
      host = bytes.join(".");
    } else {
      host = rest; // já é IPv4 pontilhado (::ffff:169.254.169.254)
    }
  }
  if (isIP(host) === 4) {
    const [a, b] = host.split(".").map(Number);
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 0) return true; // 0.0.0.0/8 (este host)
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
