/**
 * Security headers (equivalente manual ao Helmet — sem nova dependência).
 *
 * Aplicados a TODAS as respostas (API + painel estático) via hook `onSend`.
 * O painel (`src/panel/index.html`) tem `<style>` inline — por isso o CSP
 * permite `'unsafe-inline'` só em `style-src`; scripts são só o arquivo
 * externo `app.js` (`script-src 'self'`). A API só devolve JSON, nunca
 * executa script — o `unsafe-inline` de estilo não a afeta.
 * CORS: nenhum plugin registrado — same-origin por decisão (ver THREAT-MODEL).
 */
import type { FastifyInstance } from "fastify";

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; " +
    "form-action 'self'; img-src 'self' data:; script-src 'self'; " +
    "style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; object-src 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export function registerSecurityHeaders(app: FastifyInstance): void {
  app.addHook("onSend", async (_request, reply, payload) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(name, value);
    }
    return payload;
  });
}
