// Regressão (21/12/2026, auditoria quíntupla frente E3): o scan
// agendado do TruffleHog (histórico completo, run 50792397437)
// reprovou com 3 achados unverified de URI placeholder com userinfo
// em fixtures/documentação antigos (verified=0, host de exemplo).
// O literal já tinha saído do HEAD (montado em pedaços); esta trava
// barra a reincidência no HEAD: nenhuma URI com usuário e senha
// literais em um único literal em src, tests, docs, README e
// THREAT-MODEL. Fixture novo monta em pedaços, nunca o literal inteiro.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

// Padrão montado em pedaços para o próprio teste não conter o literal.
const URI_USERINFO_LITERAL = new RegExp(
  "[a-zA-Z][a-zA-Z0-9+.-]*:" + "//[^\\s\"'{}:]+:[^\\s\"'{}@]+@",
);

function arquivosTexto(dir: string, prefixo: string): string[] {
  const out: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefixo + "/" + entrada.name;
    if (entrada.isDirectory()) {
      if (entrada.name !== "node_modules") {
        out.push(...arquivosTexto(join(dir, entrada.name), rel));
      }
    } else if (/\.(ts|js|mjs|json|md|yml|yaml)$/.test(entrada.name)) {
      out.push(rel);
    }
  }
  return out;
}

describe("sem URI com userinfo literal (regressão TruffleHog 21/12)", () => {
  it("o padrão pega o literal antigo e ignora o montado em pedaços", () => {
    const antigo = ["http:", "//usuario:senha@", "exemplo.com/hook"].join("");
    const emPedacos = '"http://" + "usuario:{}@exemplo.com/hook"';
    expect(URI_USERINFO_LITERAL.test(antigo)).toBe(true);
    expect(URI_USERINFO_LITERAL.test(emPedacos)).toBe(false);
  });

  it("nenhum arquivo de src, tests, docs, README nem THREAT-MODEL traz o literal no HEAD", () => {
    const alvos = [
      ...arquivosTexto(join(RAIZ, "src"), "src"),
      ...arquivosTexto(join(RAIZ, "tests"), "tests"),
      ...arquivosTexto(join(RAIZ, "docs"), "docs"),
      "README.md",
      "THREAT-MODEL.md",
    ];
    const ofensores = alvos.filter((rel) =>
      URI_USERINFO_LITERAL.test(readFileSync(join(RAIZ, rel), "utf8")),
    );
    expect(ofensores).toEqual([]);
  });
});
