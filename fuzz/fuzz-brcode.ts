// A46 — fuzzing (fast-check) do parser BR Code (baseline v2.9).
//
// Alvo real: src/brcode.ts — parseBrCode/validateBrCode/buildBrCode
// processam payloads Pix (TLV + CRC16), dado não confiável vindo de
// fora. O property falha em exceção inesperada e só aceita os erros de
// validação documentados do parser ("Payload BR Code inválido...").
//
// Roda só no job `fuzz` (fuzz/vitest.fuzz.config.ts); o `npm test`
// padrão não pega este arquivo (sem sufixo .test).
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  buildBrCode,
  crc16Ccitt,
  parseBrCode,
  parseSubfields,
  validateBrCode,
} from "../src/brcode.js";

const NUM_RUNS = Number(process.env.FUZZ_RUNS ?? "1000");

describe("fuzz: BR Code (parseBrCode/validateBrCode)", () => {
  it("parseBrCode: só retorna Map ou lança o erro documentado", () => {
    fc.assert(
      fc.property(fc.string(), (payload) => {
        try {
          const fields = parseBrCode(payload);
          expect(fields).toBeInstanceOf(Map);
          for (const [id, value] of fields) {
            expect(id).toMatch(/^\d{2}$/);
            expect(typeof value).toBe("string");
          }
        } catch (err) {
          expect(err).toBeInstanceOf(Error);
          expect((err as Error).message).toMatch(/^Payload BR Code inválido/);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("parseSubfields: mesmo contrato do parseBrCode", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        try {
          expect(parseSubfields(value)).toBeInstanceOf(Map);
        } catch (err) {
          expect(err).toBeInstanceOf(Error);
          expect((err as Error).message).toMatch(/^Payload BR Code inválido/);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("validateBrCode: nunca lança; valid=true <=> sem erros", () => {
    fc.assert(
      fc.property(fc.string(), (payload) => {
        const result = validateBrCode(payload);
        expect(typeof result.valid).toBe("boolean");
        expect(Array.isArray(result.errors)).toBe(true);
        expect(result.valid).toBe(result.errors.length === 0);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("crc16Ccitt: nunca lança e devolve 4 hex maiúsculos", () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        expect(crc16Ccitt(input)).toMatch(/^[0-9A-F]{4}$/);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("buildBrCode -> parseBrCode/validateBrCode: round-trip válido", () => {
    const nameArb = fc
      .string({ minLength: 1, maxLength: 25 })
      .filter((s) => /[A-Za-z0-9]/.test(s));
    fc.assert(
      fc.property(
        fc.record({
          pixKey: fc.string({ minLength: 1, maxLength: 77 }),
          receiverName: nameArb,
          receiverCity: nameArb,
          amountCents: fc.integer({ min: 1, max: 1_000_000_00 }),
          txid: fc
            .string({ minLength: 1, maxLength: 25 })
            .filter((s) => /^[A-Za-z0-9]+$/.test(s)),
        }),
        (input) => {
          const payload = buildBrCode(input);
          expect(validateBrCode(payload).valid).toBe(true);
          const fields = parseBrCode(payload);
          expect(fields.get("00")).toBe("01");
          expect(fields.get("53")).toBe("986");
          expect(fields.get("58")).toBe("BR");
          expect(fields.get("63")).toBe(crc16Ccitt(payload.slice(0, payload.length - 4))); // campo 63 = últimos 8 chars; lastIndexOf("6304") falha quando o CRC é 6304 (ver brcode.ts)
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
