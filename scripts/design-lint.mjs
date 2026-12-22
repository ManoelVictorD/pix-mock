// design-lint (baseline A160): regra de design system verificavel por
// maquina. Reprova valor cru de cor, espaco, tipografia e raio fora dos
// tokens, com ratchet medido contra scripts/design-lint.baseline.json:
// falha se surgir valor novo fora da baseline ou se a contagem de um
// valor existente aumentar. Definicao de token (--nome: valor) nao e
// uso cru; breakpoint em @media/@container nao e espaco de layout;
// hairline de 1px e excecao declarada. Excecao pontual so nomeada no
// proprio arquivo: comentario "design-lint-allow: <motivo>" na linha
// ou na linha anterior. Regenerar a baseline (so para baixar o ratchet
// ou registrar migracao consciente): node scripts/design-lint.mjs
// --update-baseline (recusado em CI).
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

const RAIZ = process.cwd();
const BASELINE = join(RAIZ, "scripts", "design-lint.baseline.json");
const PULAR_DIR = new Set(["node_modules", ".git", "dist", "dist-electron",
  "coverage", "release", "build", "vendor", "visual-baselines", "tests",
  "test", "__tests__", "e2e"]);
const EXT_CSS = new Set([".css", ".scss", ".sass", ".less", ".html", ".htm",
  ".tsx", ".jsx", ".vue", ".svelte"]);
const EXT_JS = new Set([".js", ".mjs", ".cjs", ".ts"]);
const RE_COR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\s*\(/g;
const RE_ESPACO = /\b(?:margin|padding|gap|row-gap|column-gap|top|right|bottom|left|inset|width|height|min-width|min-height|max-width|max-height|flex-basis)(?:-[a-z]+)?\s*:\s*([^;{}]+)/g;
const RE_TIPO = /\b(font-size|font-family|font-weight|line-height|letter-spacing)\s*:\s*([^;{}]+)/g;
const RE_RAIO = /\bborder(?:-[a-z]+)*-radius\s*:\s*([^;{}]+)/g;
const RE_COMPRIMENTO = /-?\d+(?:\.\d+)?(?:px|rem|em|pt|vw|vh|vmin|vmax|ch|ex)\b/g;

function ler(caminho) {
  const fd = openSync(caminho, "r");
  try {
    if (!fstatSync(fd).isFile()) return null;
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

function arquivos(dir, saida) {
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    if (PULAR_DIR.has(entrada.name)) continue;
    const caminho = join(dir, entrada.name);
    if (entrada.isDirectory()) { arquivos(caminho, saida); continue; }
    if (!entrada.isFile()) continue;
    const ext = extname(entrada.name).toLowerCase();
    const rel = relative(RAIZ, caminho).split("\\").join("/");
    if (rel.startsWith("scripts/design-lint.")) continue;
    if (/\.min\.(js|css)$/.test(entrada.name)) continue;
    if (/\.(test|spec|stories)\.[jt]sx?$/.test(entrada.name)) continue;
    if (EXT_CSS.has(ext)) saida.push({ caminho, rel, completo: true });
    else if (EXT_JS.has(ext) && /^(src|web|public|app|frontend|client|panel)\//.test(rel)) {
      saida.push({ caminho, rel, completo: false });
    }
  }
  return saida;
}

function valoresDe(linha, completo) {
  const achados = [];
  const semVar = linha.replace(/var\([^)]*\)/g, "var(--token)")
    .replace(/url\([^)]*\)/g, "url()");
  for (const m of semVar.matchAll(RE_COR)) {
    achados.push(["cor", m[0].toLowerCase().replace(/\s+/g, "")]);
  }
  if (!completo) return achados;
  for (const [categoria, re] of [["espaco", RE_ESPACO], ["raio", RE_RAIO]]) {
    for (const m of semVar.matchAll(re)) {
      for (const c of m[1].matchAll(RE_COMPRIMENTO)) {
        if (c[0] === "1px" || c[0] === "-1px") continue;
        achados.push([categoria, c[0]]);
      }
    }
  }
  for (const m of semVar.matchAll(RE_TIPO)) {
    const valor = m[2].trim().toLowerCase();
    if (valor.startsWith("var(") || valor === "inherit" || valor === "initial") continue;
    if (m[1] === "font-family") {
      if (!/^(inherit|initial|unset)$/.test(valor)) achados.push(["tipografia", `font-family:${valor}`]);
    } else if (m[1] === "font-weight") {
      if (/^[1-9]00$/.test(valor)) achados.push(["tipografia", `font-weight:${valor}`]);
    } else {
      for (const c of valor.matchAll(RE_COMPRIMENTO)) {
        achados.push(["tipografia", `${m[1]}:${c[0]}`]);
      }
    }
  }
  return achados;
}

function medir() {
  const contagem = new Map();
  for (const { caminho, rel, completo } of arquivos(RAIZ, [])) {
    const texto = ler(caminho);
    if (texto === null) continue;
    const linhas = texto.split("\n");
    linhas.forEach((linha, i) => {
      if (/design-lint-allow:\s*\S/.test(linha)) return;
      if (i > 0 && /design-lint-allow:\s*\S/.test(linhas[i - 1])) return;
      if (/^\s*(--[\w-]+|\$[\w-]+|@[\w-]+)\s*:/.test(linha)) return;
      if (/^\s*@(media|container|supports)\b/.test(linha)) return;
      for (const [categoria, valor] of valoresDe(linha, completo)) {
        const chave = `${rel}|${categoria}|${valor}`;
        contagem.set(chave, (contagem.get(chave) || 0) + 1);
      }
    });
  }
  return contagem;
}

const medido = medir();
const total = [...medido.values()].reduce((a, b) => a + b, 0);

if (process.argv.includes("--update-baseline")) {
  if (process.env.CI) {
    console.error("design-lint: --update-baseline recusado em CI.");
    process.exit(1);
  }
  const entradas = Object.fromEntries([...medido.entries()].sort());
  const doc = {
    criterio: "A160 design-lint ratchet",
    nota: "Valores crus existentes na adocao. Falha se aumentar ou surgir valor novo fora desta baseline. Baixar a baseline ao migrar para token: node scripts/design-lint.mjs --update-baseline",
    total,
    entradas,
  };
  writeFileSync(BASELINE, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`design-lint: baseline gravada com ${total} valores crus em ${medido.size} chaves.`);
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(ler(BASELINE) || "{}").entradas || {};
} catch {
  console.error("design-lint: baseline ausente ou invalida em scripts/design-lint.baseline.json");
  process.exit(1);
}
const problemas = [];
const diminuiu = [];
for (const [chave, n] of [...medido.entries()].sort()) {
  const permitido = baseline[chave] || 0;
  if (n > permitido) {
    problemas.push(`${chave}: ${n} ocorrencias, baseline permite ${permitido} (use token ou excecao nomeada design-lint-allow)`);
  }
}
for (const [chave, permitido] of Object.entries(baseline)) {
  const n = medido.get(chave) || 0;
  if (n < permitido) diminuiu.push(`${chave}: ${permitido} -> ${n}`);
}
if (problemas.length) {
  console.error(`design-lint REPROVOU (A160): valor cru fora do token.\n${problemas.join("\n")}`);
  process.exit(1);
}
if (diminuiu.length) {
  console.log(`design-lint: ratchet pode baixar (${diminuiu.length} chaves); rode --update-baseline para travar o ganho.`);
}
console.log(`design-lint OK (A160): ${total} valores crus dentro da baseline, nenhum novo.`);
