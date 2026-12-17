// Regressão auditoria especializada 17/12/2026: sem X-Api-Key a tabela de
// cobranças ficava presa em "Carregando…" para sempre.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("auditoria especializada 17/12 — estado sem chave", () => {
  it("painel não nasce em Carregando e trata o erro na tabela", () => {
    const html = readFileSync(
      new URL("../src/panel/index.html", import.meta.url),
      "utf8",
    );
    const js = readFileSync(new URL("../src/panel/app.js", import.meta.url), "utf8");
    expect(html).not.toContain("Carregando…");
    expect(js).toContain("Informe a X-Api-Key para listar as cobranças.");
  });
});
