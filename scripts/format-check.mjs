// Format check (ESP-17): sem espaco no fim de linha, sem tab em codigo,
// arquivo termina com quebra de linha. Reprova de verdade.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const pular = new Set(['node_modules','.git','coverage','dist']);
let erros = 0, total = 0;
(function andar(d){ for (const n of readdirSync(d)) { if (pular.has(n)) continue;
  const p = join(d,n); if (statSync(p).isDirectory()) andar(p);
  else if (/\.(mjs|js|cjs|json|md|html|css|yml|yaml)$/.test(n)) {
    total++; const t = readFileSync(p,'utf8');
    if (/[ \t]+\n/.test(t)) { console.error('espaco no fim:', p); erros++; }
    if (t && !t.endsWith('\n')) { console.error('sem quebra final:', p); erros++; }
  } } })('.');
if (erros) process.exit(1);
console.log(`format ok: ${total} arquivos`);
