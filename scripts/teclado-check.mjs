// Teclado em uso (ESP-16): ordem de tabulacao e foco visivel no HTML
// servido, sem dependencia nova. Falha (exit 1) se regredir.
import { readFileSync, existsSync } from 'node:fs';
const alvo = ['index.html','public/index.html','dist/index.html'].find(existsSync);
if (!alvo) { console.error('sem index.html'); process.exit(1); }
const html = (readFileSync(alvo, 'utf8') + (existsSync(alvo.replace(/index\.html$/, 'elevacao-a11y.css')) ? readFileSync(alvo.replace(/index\.html$/, 'elevacao-a11y.css'), 'utf8') : ''));
const erros = [];
if (!html.includes('skip-link')) erros.push('sem skip link');
if (!html.includes(':focus-visible')) erros.push('sem foco visivel');
if (!html.includes('prefers-reduced-motion')) erros.push('sem movimento reduzido');
const focaveis = [...html.matchAll(/<(a|button|input|select|textarea)\b[^>]*>/gi)]
  .filter(m => !/tabindex\s*=\s*"-1"/.test(m[0]) && !/\bdisabled\b/.test(m[0]));
const positivos = focaveis.filter(m => /tabindex\s*=\s*"[1-9]/.test(m[0]));
if (positivos.length) erros.push('tabindex positivo quebra a ordem natural');
if (erros.length) { console.error('teclado:', erros.join('; ')); process.exit(1); }
console.log(`teclado ok: ${focaveis.length} focaveis em ordem natural, skip link e foco presentes`);
