// Lint real (ESP-17): sintaxe de todo JS/MJS + regras de higiene que
// reprovam: eval, document.write, console.log esquecido em src, TODO.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
const pular = new Set(['node_modules','.git','coverage','dist']);
const arquivos = [];
(function andar(d){ for (const n of readdirSync(d)) { if (pular.has(n)) continue;
  const p = join(d,n); if (statSync(p).isDirectory()) andar(p);
  else if (/\.(mjs|js|cjs)$/.test(n)) arquivos.push(p); } })('.');
let erros = 0;
for (const f of arquivos) {
  try { execFileSync(process.execPath, ['--check', f], {stdio:'pipe'}); }
  catch { console.error('sintaxe:', f); erros++; }
  const t = readFileSync(f,'utf8');
  if (/\beval\s*\(|document\.write\s*\(/.test(t)) { console.error('padrao proibido:', f); erros++; }
  if (f.startsWith('src/') && /console\.log\s*\(/.test(t)) { console.error('console.log em src:', f); erros++; }
}
if (erros) process.exit(1);
console.log(`lint ok: ${arquivos.length} arquivos`);
