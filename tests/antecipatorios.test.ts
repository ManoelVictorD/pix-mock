// Testes antecipatórios (A109): metamórfico round-trip + diferencial de adulteração.
import { describe, expect, it } from "vitest";
import { buildBrCode, parseBrCode, validateBrCode } from "../src/brcode.js";

const BASE = {
  pixKey: "pix-mock@exemplo.com.br", receiverName: "PIX MOCK",
  receiverCity: "BELO HORIZONTE", amountCents: 2590, txid: "PM1234567890ABCDEF",
};
describe("antecipatórios", () => {
  it("metamórfico: build→parse preserva campos; mudar valor muda o payload", () => {
    const payload = buildBrCode(BASE);
    const campos = parseBrCode(payload);
    expect(campos.get("54")).toBe("25.90");
    expect(buildBrCode({ ...BASE, amountCents: 2591 })).not.toBe(payload);
    expect(validateBrCode(payload).valid).toBe(true);
  });
  it("diferencial: adulterar um dígito invalida o CRC", () => {
    const payload = buildBrCode(BASE);
    const adulterado = payload.replace("25.90", "25.99");
    expect(validateBrCode(adulterado).valid).toBe(false);
  });
});
