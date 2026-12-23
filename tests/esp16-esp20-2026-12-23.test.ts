// Gate ESP-16/ESP-20 (2026-12-23): cores forcadas com
// cores do sistema e foco visivel, runbook de operacao completo.
// Remover o bloco ou uma secao reprova a suite e o CI.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();

describe("ESP-16/ESP-20 2026-12-23", () => {
  it("forced-colors com cores do sistema e foco Highlight", () => {
    const css = readFileSync(join(RAIZ, "src/panel/styles.css"), "utf8");
    expect(css).toContain("@media (forced-colors: active)");
    const bloco = css.split("@media (forced-colors: active)")[1];
    for (const cor of ["Canvas", "CanvasText", "Highlight",
      "HighlightText", "ButtonFace", "ButtonText", "LinkText",
      "GrayText"]) {
      expect(bloco, cor).toContain(cor);
    }
    expect(bloco).toContain(":focus-visible");
    expect(bloco).toContain("outline: 3px solid Highlight");
    expect(bloco).not.toContain("forced-color-adjust: none");
  });

  it("runbook ESP-20 com secoes, rollback, SLO e taxa de queima", () => {
    const runbook = readFileSync(join(RAIZ, "docs/RUNBOOK.md"), "utf8");
    for (const secao of [
    "## Sintomas e primeiros sinais",
    "## Onde olhar: logs, métricas e health",
    "## Diagnóstico passo a passo",
    "## Mitigação",
    "## Rollback",
    "## Alerta por taxa de queima do orçamento de erro",
    "## Escalação",
    "## Pós-incidente",
    ]) {
      expect(runbook, secao).toContain(secao);
    }
    expect(runbook).toContain("docs/ROLLBACK.md");
    expect(runbook).toContain("docs/SLO.md");
    for (const limiar of ["14,4x", "6x", "1 h", "5 min", "6 h", "30 min"]) {
      expect(runbook, limiar).toContain(limiar);
    }
    expect(runbook).not.toContain("\u2014");
    const especialistas = readFileSync(join(RAIZ, "docs/ESPECIALISTAS.md"), "utf8");
    expect(especialistas).toContain("RUNBOOK.md");
  });
});
