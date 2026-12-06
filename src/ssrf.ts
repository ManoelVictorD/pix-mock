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
