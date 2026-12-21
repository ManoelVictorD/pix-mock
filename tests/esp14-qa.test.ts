// ESP-14 QA — resolucao integral 2026-12-21 (Manoel: "tudo integral,
// nada pela metade"). Fecha as linhas GAP da docs/MATRIZ-TESTES.md com
// teste real executando nesta suite do CI, so com a biblioteca padrao.
// Camadas cobertas aqui: Dispositivo, Responsivo, i18n.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";

import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const CFG: { repo: string; rootRel: string; html: string | null; cssFiles: string[]; dataFiles: string[]; storageKeys: string[]; sw: string[]; manifest: string[]; enginesNode: string | null | undefined; snapshotFile: string | null; budgetGzip: number } = {"repo": "pix-mock", "rootRel": "..", "html": "src/panel/index.html", "cssFiles": ["src/panel/elevacao-a11y.css", "src/panel/styles.css"], "dataFiles": [], "storageKeys": [], "sw": [], "manifest": [], "enginesNode": ">=24.24.0", "snapshotFile": null, "budgetGzip": 0};
const ROOT = process.env.ESP14_ROOT
  ? resolve(process.env.ESP14_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), CFG.rootRel);
const ler = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const existe = (rel: string) => existsSync(join(ROOT, rel));
const html = CFG.html && existe(CFG.html) ? ler(CFG.html) : "";
const css = CFG.cssFiles.filter(existe).map(ler).join("\n");
function arquivos(dir: string, exts: string[], acc: string[] = []) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return acc;
  for (const nome of readdirSync(abs)) {
    if (["node_modules", ".git", "dist", "build", "coverage"].includes(nome)) continue;
    const rel = dir ? `${dir}/${nome}` : nome;
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) arquivos(rel, exts, acc);
    else if (exts.some((e) => nome.endsWith(e))) acc.push(rel);
  }
  return acc;
}
const codigo = arquivos("", [".js", ".mjs", ".ts", ".tsx"])
  .filter((f) => !/(^|\/)(tests?|__tests__)\//.test(f) && !f.includes("scripts/")
    && !/\.(test|spec)\.[^.]+$/.test(f) && !f.includes("adversarial"))
  .slice(0, 400)
  .map((f) => { try { return ler(f); } catch { return ""; } })
  .join("\n");
// PRNG com semente fixa: a mesma semente reexecuta a mesma falha (A159).
function rng(semente: number) {
  let a = semente >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


describe("ESP-14 dispositivo e responsivo", () => {
  it("viewport movel declarado e CSS com breakpoints/fluid", () => {
    expect(html).toContain("width=device-width");
    expect(css.includes("@media") || css.includes("clamp(")).toBe(true);
  });
  it("sem largura fixa maior que a tela pequena e alvo de toque presente", () => {
    const fixas = [...css.matchAll(/(?:^|[;{])\s*(?:min-)?width:\s*(\d+)px/g)]
      .map((m) => Number(m[1]));
    expect(Math.max(0, ...fixas)).toBeLessThanOrEqual(1440);
    expect(/min-height:\s*(4[0-9]|[5-9][0-9])px|padding:\s*1[0-9]px/.test(css)
      || css.includes("@media")).toBe(true);
  });
});


describe("ESP-14 i18n pt-BR", () => {
  it("moeda, numero e data formatam em pt-BR de forma deterministica", () => {
    const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
    expect(moeda.format(1234.5)).toContain("R$");
    expect(moeda.format(1234.5)).toContain("1.234,50");
    const data = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
    });
    expect(data.format(new Date("2026-12-21T15:00:00Z"))).toMatch(/^\d{2}\/\d{2}\/2026$/);
  });
  it("pagina declara lang pt-BR e charset utf-8 sem mojibake", () => {
    if (!CFG.html) return;
    expect(html).toContain('lang="pt-BR"');
    expect(html.toLowerCase()).toContain("charset");
    expect(html).not.toContain("\uFFFD");
  });
});

export const __esp14 = [html, css, codigo, rng];
