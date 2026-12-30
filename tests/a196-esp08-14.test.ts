import { spawnSync } from "node:child_process";
import { request } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BuiltApp } from "../src/server.js";
import { buildBrCode, validateBrCode } from "../src/brcode.js";
import { authHeaders, makeTestApp, TEST_API_KEY } from "./helpers.js";


type CasoDePares<T extends Record<string, readonly unknown[]>> = {
  [K in keyof T]: T[K][number];
};

function casosDePares<T extends Record<string, readonly unknown[]>>(
  modelo: T,
  inviaveis: Set<string> = new Set(),
): { casos: CasoDePares<T>[]; cobertura: number; pares: number; produto: number } {
  const nomes = Object.keys(modelo) as (keyof T & string)[];
  let combinacoes: Record<string, unknown>[] = modelo[nomes[0]].map(
    (v) => ({ [nomes[0]]: v }),
  );
  for (const nome of nomes.slice(1)) {
    combinacoes = combinacoes.flatMap((c) =>
      modelo[nome].map((v) => ({ ...c, [nome]: v })),
    );
  }
  const chave = (a: string, va: unknown, b: string, vb: unknown) =>
    `${a}=${String(va)}|${b}=${String(vb)}`;
  const pares = new Set<string>();
  for (let i = 0; i < nomes.length; i += 1) {
    for (let j = i + 1; j < nomes.length; j += 1) {
      for (const va of modelo[nomes[i]]) {
        for (const vb of modelo[nomes[j]]) {
          const k = chave(nomes[i], va, nomes[j], vb);
          if (!inviaveis.has(k)) pares.add(k);
        }
      }
    }
  }
  const cobertos = new Set<string>();
  const casos: Record<string, unknown>[] = [];
  const paresDoCaso = (c: Record<string, unknown>): string[] => {
    const lista: string[] = [];
    for (let i = 0; i < nomes.length; i += 1) {
      for (let j = i + 1; j < nomes.length; j += 1) {
        lista.push(chave(nomes[i], c[nomes[i]], nomes[j], c[nomes[j]]));
      }
    }
    return lista;
  };
  while (cobertos.size < pares.size) {
    let melhor: Record<string, unknown> | null = null;
    let ganho = -1;
    for (const c of combinacoes) {
      const g = paresDoCaso(c).filter((k) => pares.has(k) && !cobertos.has(k)).length;
      if (g > ganho) { ganho = g; melhor = c; }
    }
    if (!melhor || ganho <= 0) break;
    casos.push(melhor);
    for (const k of paresDoCaso(melhor)) if (pares.has(k)) cobertos.add(k);
  }
  return {
    casos: casos as CasoDePares<T>[],
    cobertura: cobertos.size / pares.size,
    pares: pares.size,
    produto: combinacoes.length,
  };
}

let built: BuiltApp;
beforeEach(() => { built = makeTestApp(); });
afterEach(async () => { await built.app.close(); });

describe("ESP-14 pares do BR Code", () => {
  it("valor, recebedor, cidade e txid cobrem todos os pares", () => {
    const modelo = {
      amountCents: [1, 2590, 100000],
      receiverName: ["Loja Central", "Açougue do Bairro Com Nome Longo"],
      receiverCity: ["Belo Horizonte", "São Paulo"],
      txid: ["abc123", "PEDIDO20261230"],
    };
    const { casos, cobertura, produto } = casosDePares(modelo);
    expect(cobertura).toBe(1);
    expect(casos.length).toBeLessThan(produto);
    for (const c of casos) {
      const payload = buildBrCode({ pixKey: "loja@exemplo.com.br", ...c });
      expect(validateBrCode(payload).valid).toBe(true);
    }
  });
});

describe("ESP-11 adulteração de método nas rotas que mudam estado", () => {
  it("método trocado, inventado e sobrescrito não paga, não expira e não cria", async () => {
    const criada = await built.app.inject({
      method: "POST", url: "/v1/charges", headers: authHeaders(),
      payload: { amount_cents: 2590 },
    });
    expect(criada.statusCode).toBe(201);
    const id = criada.json().id ?? criada.json().charge?.id;
    expect(id).toBeTruthy();
    for (const metodo of ["GET", "PUT", "PATCH", "DELETE"]) {
      const comCorpo = metodo === "PUT" || metodo === "PATCH" || metodo === "DELETE";
      const r = await built.app.inject({
        method: metodo, url: `/v1/charges/${id}/simulate-pay`,
        headers: comCorpo ? authHeaders() : { "x-api-key": TEST_API_KEY },
        payload: comCorpo ? {} : undefined,
      });
      expect([404, 405], metodo).toContain(r.statusCode);
    }
    // Método inventado não passa pelo inject: vai por socket real.
    const endereco = await built.app.listen({ port: 0, host: "127.0.0.1" });
    const porta = Number(new URL(endereco).port);
    const inventado = await new Promise<number>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port: porta, path: `/v1/charges/${id}/simulate-pay`, method: "BREW",
          headers: { "x-api-key": TEST_API_KEY } },
        (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); },
      );
      req.on("error", reject);
      req.end();
    });
    expect([400, 404, 405]).toContain(inventado);
    const sobrescrita = await built.app.inject({
      method: "GET", url: `/v1/charges/${id}/simulate-pay?_method=POST`,
      headers: { ...authHeaders(), "x-http-method-override": "POST" },
    });
    expect([404, 405]).toContain(sobrescrita.statusCode);
    const escritaEmLeitura = await built.app.inject({
      method: "POST", url: `/v1/charges/${id}`, headers: authHeaders(),
      payload: { amount_cents: 1 },
    });
    expect([404, 405]).toContain(escritaEmLeitura.statusCode);
    const relida = await built.app.inject({
      method: "GET", url: `/v1/charges/${id}`, headers: authHeaders(),
    });
    expect(relida.statusCode).toBe(200);
    expect(relida.json().status).not.toBe("paid");
    expect(relida.json().status).not.toBe("expired");
    expect(relida.json().paid_at ?? null).toBeNull();
  });
});

describe("ESP-10 queima multijanela executável", () => {
  const rodar = (args: string[]) => spawnSync(
    process.execPath, ["scripts/taxa-de-queima.mjs", ...args], { encoding: "utf8" },
  );
  it("chama só com limiar cruzado nas duas janelas", () => {
    const chamado = rodar(["0.005", "80", "1000", "10", "100", "14.4"]);
    expect(chamado.status).toBe(1);
    expect(JSON.parse(chamado.stdout).nivel).toBe("chamado");
    const rajada = rodar(["0.005", "10", "1000", "10", "100", "14.4"]);
    expect(rajada.status).toBe(0);
    expect(JSON.parse(rajada.stdout).nivel).toBe("nenhum");
    const tarefa = rodar(["0.005", "10", "1000", "2", "100", "1"]);
    expect(tarefa.status).toBe(0);
    expect(JSON.parse(tarefa.stdout).nivel).toBe("tarefa");
  });
});
