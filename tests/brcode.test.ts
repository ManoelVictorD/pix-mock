import { describe, expect, it } from "vitest";
import {
  buildBrCode,
  crc16Ccitt,
  formatAmount,
  normalizeBrCodeText,
  parseBrCode,
  parseSubfields,
  tlv,
  validateBrCode,
} from "../src/brcode.js";

const BASE = {
  pixKey: "pix-mock@exemplo.com.br",
  receiverName: "PIX MOCK",
  receiverCity: "BELO HORIZONTE",
  amountCents: 2590,
  txid: "PM1234567890ABCDEF",
};

describe("crc16Ccitt", () => {
  it("vetor canônico CRC16-CCITT-FALSE: '123456789' -> 29B1", () => {
    expect(crc16Ccitt("123456789")).toBe("29B1");
  });

  it("vetor de payload real documentado -> D346", () => {
    const payload =
      "00020101021126440014BR.GOV.BCB.PIX0122contato@exemplo.com.br5204000053039865406149.905802BR5914ATLAS SOLUCOES6009SAO PAULO62110507PED00016304";
    expect(crc16Ccitt(payload)).toBe("D346");
  });

  it("string vazia -> FFFF", () => {
    expect(crc16Ccitt("")).toBe("FFFF");
  });

  it("retorna sempre 4 hexadecimais maiúsculos", () => {
    expect(crc16Ccitt("qualquer coisa")).toMatch(/^[0-9A-F]{4}$/);
  });

  it("muda quando qualquer caractere muda", () => {
    expect(crc16Ccitt("abc")).not.toBe(crc16Ccitt("abd"));
  });
});

describe("tlv", () => {
  it("monta ID + tamanho (2 dígitos) + valor", () => {
    expect(tlv("00", "01")).toBe("000201");
    expect(tlv("59", "PIX MOCK")).toBe("5908PIX MOCK");
  });

  it("rejeita valor com mais de 99 caracteres", () => {
    expect(() => tlv("59", "x".repeat(100))).toThrow(/99/);
  });
});

describe("formatAmount", () => {
  it("centavos -> reais com ponto decimal e 2 casas", () => {
    expect(formatAmount(2590)).toBe("25.90");
    expect(formatAmount(100)).toBe("1.00");
    expect(formatAmount(5)).toBe("0.05");
    expect(formatAmount(1_000_000)).toBe("10000.00");
  });

  it("rejeita zero, negativo e não-inteiro", () => {
    expect(() => formatAmount(0)).toThrow();
    expect(() => formatAmount(-100)).toThrow();
    expect(() => formatAmount(10.5)).toThrow();
  });
});

describe("normalizeBrCodeText", () => {
  it("remove acentos e põe em maiúsculas", () => {
    expect(normalizeBrCodeText("João da Silva", 25)).toBe("JOAO DA SILVA");
    expect(normalizeBrCodeText("São Paulo", 15)).toBe("SAO PAULO");
  });

  it("trunca no limite do manual", () => {
    expect(normalizeBrCodeText("A".repeat(30), 25)).toHaveLength(25);
    expect(normalizeBrCodeText("B".repeat(20), 15)).toHaveLength(15);
  });

  it("rejeita texto que fica vazio após normalização", () => {
    expect(() => normalizeBrCodeText("***", 25)).toThrow();
  });
});

describe("buildBrCode", () => {
  it("gera payload com todos os campos na ordem certa", () => {
    const payload = buildBrCode(BASE);
    const fields = parseBrCode(payload);
    expect(fields.get("00")).toBe("01");
    expect(fields.get("52")).toBe("0000");
    expect(fields.get("53")).toBe("986");
    expect(fields.get("54")).toBe("25.90");
    expect(fields.get("58")).toBe("BR");
    expect(fields.get("59")).toBe("PIX MOCK");
    expect(fields.get("60")).toBe("BELO HORIZONTE");
    expect([...fields.keys()]).toEqual(["00", "26", "52", "53", "54", "58", "59", "60", "62", "63"]);
  });

  it("campo 26 carrega GUI br.gov.bcb.pix + chave Pix", () => {
    const payload = buildBrCode(BASE);
    const sub = parseSubfields(parseBrCode(payload).get("26")!);
    expect(sub.get("00")).toBe("br.gov.bcb.pix");
    expect(sub.get("01")).toBe("pix-mock@exemplo.com.br");
  });

  it("campo 62 carrega o txid no subcampo 05", () => {
    const payload = buildBrCode(BASE);
    const sub = parseSubfields(parseBrCode(payload).get("62")!);
    expect(sub.get("05")).toBe("PM1234567890ABCDEF");
  });

  it("o payload gerado passa na própria validação (CRC confere)", () => {
    const payload = buildBrCode(BASE);
    expect(validateBrCode(payload)).toEqual({ valid: true, errors: [] });
  });

  it("aceita chave Pix do tipo CPF, CNPJ, e-mail, telefone e aleatória", () => {
    for (const pixKey of [
      "12345678909",
      "12345678000190",
      "fulano@exemplo.com.br",
      "+5531999998888",
      "123e4567-e12b-12d1-a456-426655440000",
    ]) {
      expect(validateBrCode(buildBrCode({ ...BASE, pixKey })).valid).toBe(true);
    }
  });

  it("rejeita txid com hífen, espaço ou acento", () => {
    expect(() => buildBrCode({ ...BASE, txid: "PEDIDO-123" })).toThrow(/txid/);
    expect(() => buildBrCode({ ...BASE, txid: "PEDIDO 123" })).toThrow(/txid/);
    expect(() => buildBrCode({ ...BASE, txid: "PEDIDÃO123" })).toThrow(/txid/);
  });

  it("rejeita txid vazio e txid com mais de 25 caracteres", () => {
    expect(() => buildBrCode({ ...BASE, txid: "" })).toThrow(/txid/);
    expect(() => buildBrCode({ ...BASE, txid: "A".repeat(26) })).toThrow(/txid/);
  });

  it("aceita txid com exatamente 25 caracteres", () => {
    expect(validateBrCode(buildBrCode({ ...BASE, txid: "A".repeat(25) })).valid).toBe(true);
  });

  it("dois valores diferentes geram CRCs diferentes", () => {
    const a = buildBrCode(BASE);
    const b = buildBrCode({ ...BASE, amountCents: 2591 });
    expect(a.slice(-4)).not.toBe(b.slice(-4));
  });
});

describe("validateBrCode", () => {
  it("rejeita payload com CRC adulterado", () => {
    const payload = buildBrCode(BASE);
    const adulterado = payload.slice(0, -4) + "0000";
    const result = validateBrCode(adulterado);
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/CRC16/);
  });

  it("rejeita payload truncado", () => {
    const result = validateBrCode(buildBrCode(BASE).slice(0, 40));
    expect(result.valid).toBe(false);
  });

  it("aceita payload válido cujo CRC calculado é 6304 (regressão A46 — 11/12/2026)", () => {
    // Achado do fuzz: lastIndexOf("6304") caía dentro do valor do CRC e o
    // payload válido era rejeitado como "CRC inválido" (semente 1218819852).
    const payload = buildBrCode({
      pixKey: "1",
      receiverName: "q NR8Fd",
      receiverCity: "8 ",
      amountCents: 99932784,
      txid: "DBmrPX",
    });
    expect(payload.endsWith("63046304")).toBe(true);
    const result = validateBrCode(payload);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejeita payload sem campo 26 (sem dados do recebedor)", () => {
    const sem26 = "0002015204000053039865802BR5908PIX MOCK6009SAO PAULO6304";
    const result = validateBrCode(sem26 + crc16Ccitt(sem26));
    expect(result.valid).toBe(false);
    expect(result.errors.join(" ")).toMatch(/26/);
  });
});
