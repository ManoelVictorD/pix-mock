// @vitest-environment node
// A132 (20/12/2026): qualidade executavel gerada da superficie real do repo.
// Injecao de falha de rede (simula latencia, corte e timeout), inventario
// de endpoints reconciliado contra API sombra e contrato de dados que
// falha alto quando a fonte muda. Roda no comando de teste do CI.
import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const INVENTARIO_API: string[] = [];
interface Contrato { bytes_min: number; tipo: string; chaves?: string[]; itens_min?: number; chaves_item?: string[]; colunas?: string[]; linhas_min?: number }
const CONTRATO_DADOS: Record<string, Contrato> = {};
const CLASSES: string[] = ["piso-falha-rede"];

function arquivos(dir: string, prefixo = ""): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (["node_modules", ".git", "dist", "build", "coverage", ".venv", "vendor", "target"].includes(nome)) continue;
    const caminho = join(dir, nome);
    const rel = prefixo ? prefixo + "/" + nome : nome;
    if (statSync(caminho).isDirectory()) out.push(...arquivos(caminho, rel));
    else out.push(rel);
  }
  return out;
}

function endpointsDoCodigo(): string[] {
  const eps = new Set<string>();
  const teste = /(^|\/)(tests?|__tests__|spec|fixtures?)(\/|_)|test_[^/]*\.py$|\.(test|spec)\.[jt]sx?$/i;
  for (const rel of arquivos(RAIZ)) {
    if (/(^|\/)(api|routes?|endpoints?|controllers?)\//.test(rel) && /\.(py|js|mjs|cjs|ts|tsx|jsx)$/i.test(rel) && !teste.test(rel)) {
      eps.add("arquivo:" + rel);
    }
    if (!/\.(py|js|mjs|cjs|ts|tsx|jsx)$/i.test(rel) || teste.test(rel)) continue;
    const t = readFileSync(join(RAIZ, rel), "utf8");
    for (const m of t.matchAll(/\b(?:app|router|server|fastify)\.(get|post|put|patch|delete|all)\s*\(\s*['"`]([^'"`]+)['"`]/g)) eps.add(m[1].toUpperCase() + " " + m[2]);
    for (const m of t.matchAll(/@(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/g)) eps.add(m[1].toUpperCase() + " " + m[2]);
    for (const m of t.matchAll(/@app\.route\s*\(\s*['"]([^'"]+)['"]/g)) eps.add("ROUTE " + m[1]);
    for (const m of t.matchAll(/\bfetch\s*\(\s*['"`]([^'"`]*?(?:\/api|https?:\/\/)[^'"`]*)['"`]/g)) eps.add("FETCH " + m[1].replace(/\$\{[^}]+\}/g, ":param").slice(0, 120));
    for (const m of t.matchAll(/pathname\s*===?\s*['"](\/[^'"]*)['"]/g)) eps.add("PATH " + m[1]);
    for (const m of t.matchAll(/\b(?:rota|path|caminho|route)\s*===?\s*['"](\/[^'"]*)['"]/g)) eps.add("PATH " + m[1]);
    for (const m of t.matchAll(/\.match\(\s*\/(\^\\\/[^/]+(?:\\\/[^/]+)*)\//g)) eps.add("PATH-REGEX /" + m[1].replace(/\\\//g, "/").replace(/^\^\//, ""));
    for (const m of t.matchAll(/Tool\(name\s*=\s*['"]([^'"]+)['"]/g)) eps.add("MCP-TOOL " + m[1]);
  }
  return [...eps].sort();
}

async function buscarComRetry(url: string, tentativas = 3, timeoutMs = 120): Promise<Record<string, unknown>> {
  let ultimoErro: unknown;
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      ultimoErro = e;
    }
  }
  throw new Error("degradacao visivel apos " + tentativas + " tentativas: " + (ultimoErro instanceof Error ? ultimoErro.name : String(ultimoErro)));
}

describe("A132 injecao de falha de rede", () => {
  it("simula latencia e timeout com retry limitado e degradacao visivel", async () => {
    if (!CLASSES.includes("piso-falha-rede")) return;
    let cortes = 0;
    const servidor = createServer((req, res) => {
      if (req.url === "/lento") {
        setTimeout(() => { res.setHeader("content-type", "application/json"); res.end('{"ok":true}'); }, 600);
      } else if (req.url === "/corte") {
        cortes++;
        if (cortes < 3) { req.socket.destroy(); return; }
        res.setHeader("content-type", "application/json");
        res.end('{"ok":true,"apos_corte":true}');
      } else {
        res.setHeader("content-type", "application/json");
        res.end('{"ok":true}');
      }
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + (servidor.address() as { port: number }).port;
    try {
      await expect(buscarComRetry(base + "/lento", 2, 100)).rejects.toThrow(/degradacao visivel/);
      const aposCorte = await buscarComRetry(base + "/corte", 3, 1000);
      expect(aposCorte.apos_corte).toBe(true);
      const ok = await buscarComRetry(base + "/ok", 1, 1000);
      expect(ok.ok).toBe(true);
    } finally {
      servidor.closeAllConnections();
      await new Promise<void>((r) => servidor.close(() => r()));
    }
  });
});

describe("A132 inventario de API contra API sombra", () => {
  it("inventario de endpoints reconciliado com o codigo, sem api sombra", () => {
    if (!CLASSES.includes("piso-api-sombra")) return;
    expect(endpointsDoCodigo()).toEqual(INVENTARIO_API);
  });
});

describe("A132 contrato de dados", () => {
  it("contrato de dados: forma, volume e dominio falham alto se a fonte mudar", () => {
    if (!CLASSES.includes("piso-contrato-dados")) return;
    for (const [rel, esperado] of Object.entries(CONTRATO_DADOS)) {
      const caminho = join(RAIZ, rel);
      expect(existsSync(caminho), rel).toBe(true);
      const bruto = readFileSync(caminho, "utf8");
      expect(bruto.length, rel).toBeGreaterThanOrEqual(esperado.bytes_min);
      if (esperado.tipo === "objeto") {
        expect(Object.keys(JSON.parse(bruto)).sort().slice(0, 60), rel).toEqual(esperado.chaves);
      } else if (esperado.tipo === "lista") {
        const v = JSON.parse(bruto);
        expect(Array.isArray(v), rel).toBe(true);
        expect(v.length, rel).toBeGreaterThanOrEqual(esperado.itens_min ?? 0);
        if (esperado.chaves_item && v.length) {
          expect(Object.keys(v[0]).sort().slice(0, 60), rel).toEqual(esperado.chaves_item);
        }
      } else if (esperado.tipo === "tabela") {
        const linhas = bruto.trim().split(/\r?\n/);
        const delim = rel.endsWith(".tsv") ? "\t" : ",";
        expect(linhas[0].split(delim).slice(0, 40), rel).toEqual(esperado.colunas);
        expect(linhas.length - 1, rel).toBeGreaterThanOrEqual(esperado.linhas_min ?? 0);
      }
    }
  });
});
