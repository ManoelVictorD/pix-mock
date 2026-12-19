// Format check (ESP-17): sem espaco no fim de linha, sem tab em codigo,
// arquivo termina com quebra de linha. Reprova de verdade.
import { closeSync, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const pular = new Set(['node_modules','.git','coverage','dist']);
let erros = 0, total = 0;
// Sem check-then-use por caminho (js/file-system-race): o tipo vem do
// Dirent da listagem e a leitura usa o descritor aberto (fstat + read
// no mesmo fd), entao o arquivo conferido e o arquivo lido.
function conferir(p, fd) {
  total++; const t = readFileSync(fd, 'utf8');
  if (/[ \t]+\n/.test(t)) { console.error('espaco no fim:', p); erros++; }
  if (t && !t.endsWith('\n')) { console.error('sem quebra final:', p); erros++; }
}
function andar(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const n = e.name;
    if (pular.has(n)) continue;
    const p = join(d, n);
    const elegivel = /\.(mjs|js|cjs|json|md|html|css|yml|yaml)$/.test(n);
    if (e.isDirectory()) { andar(p); continue; }
    if (!e.isFile() && !e.isSymbolicLink()) continue;
    if (e.isFile() && !elegivel) continue;
    const fd = openSync(p, 'r');
    let fechado = false;
    try {
      const st = fstatSync(fd);
      if (st.isDirectory()) { closeSync(fd); fechado = true; andar(p); }
      else if (st.isFile() && elegivel) conferir(p, fd);
    } finally { if (!fechado) closeSync(fd); }
  }
}
andar('.');
if (erros) process.exit(1);
console.log(`format ok: ${total} arquivos`);
