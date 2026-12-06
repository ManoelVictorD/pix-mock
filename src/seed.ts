import { createHash } from "node:crypto";

/**
 * Gerador determinístico de txids a partir de um seed fixo.
 *
 * Mesmo seed + mesma sequência de criações => mesmos txids a cada boot.
 * O txid é "PM" + 23 caracteres hexadecimais maiúsculos (total 25, o máximo
 * permitido pelo Manual de Padrões do Pix), derivado de SHA-256(seed:contador).
 * Não é aleatório: é reproduzível por design, para testes determinísticos.
 */
export function createTxidGenerator(seed: string): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    const digest = createHash("sha256")
      .update(`${seed}:${counter}`)
      .digest("hex")
      .toUpperCase();
    return `PM${digest.slice(0, 23)}`;
  };
}

/** Deriva um segredo determinístico (apenas para testes/dev) a partir do seed. */
export function deriveFromSeed(seed: string, label: string): string {
  return createHash("sha256").update(`${seed}:${label}`).digest("hex");
}
