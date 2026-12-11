/**
 * BR Code (payload Pix) — montagem EMV TLV + CRC16-CCITT.
 *
 * Referência: Banco Central do Brasil — "Manual de Padrões para Iniciação
 * do Pix" (BR Code, baseado no EMV® QR Code Payment System).
 * Campos usados aqui (ordem crescente de ID, CRC por último):
 *   00 Payload Format Indicator ("01")
 *   26 Merchant Account Information — subcampos 00 "br.gov.bcb.pix" (GUI)
 *      e 01 chave Pix do recebedor
 *   52 Merchant Category Code ("0000")
 *   53 Transaction Currency ("986" = BRL, ISO 4217)
 *   54 Transaction Amount (ex.: "25.90", ponto decimal, sem separador de milhar)
 *   58 Country Code ("BR")
 *   59 Merchant Name (1–25 caracteres)
 *   60 Merchant City (1–15 caracteres)
 *   62 Additional Data Field — subcampo 05 = txid (1–25 caracteres, [A-Za-z0-9])
 *   63 CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF) sobre todo o
 *      payload até o "6304" inclusive.
 *
 * O CRC foi validado contra dois vetores conhecidos:
 *   - CRC16-CCITT-FALSE de "123456789" = 0x29B1 (vetor canônico)
 *   - payload real documentado (faturapdf.com) terminando em "6304D346"
 */

export const TXID_PATTERN = /^[A-Za-z0-9]{1,25}$/;

export const MAX_RECEIVER_NAME_LENGTH = 25;
export const MAX_RECEIVER_CITY_LENGTH = 15;

/** CRC16-CCITT (polinômio 0x1021, init 0xFFFF). Retorna 4 hex maiúsculos. */
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Um campo TLV: ID (2 dígitos) + tamanho (2 dígitos) + valor. */
export function tlv(id: string, value: string): string {
  if (value.length > 99) {
    throw new Error(`Campo ${id}: valor com ${value.length} caracteres excede o limite TLV de 99`);
  }
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/**
 * Normaliza nome/cidade para o BR Code: remove acentos (o payload é ASCII),
 * remove caracteres fora de [A-Z0-9 .'-] e trunca no limite do manual.
 */
export function normalizeBrCodeText(value: string, maxLength: number): string {
  const ascii = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (ascii.length === 0) {
    throw new Error("Nome/cidade do recebedor não pode ficar vazio após normalização");
  }
  return ascii.slice(0, maxLength);
}

/** Formata centavos inteiros como valor decimal do campo 54 ("25.90"). */
export function formatAmount(amountCents: number): string {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error("amountCents deve ser um inteiro positivo (centavos)");
  }
  return (amountCents / 100).toFixed(2);
}

export interface BrCodeInput {
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  amountCents: number;
  txid: string;
}

/** Monta o payload BR Code completo (string "copia e cola"), com CRC16. */
export function buildBrCode(input: BrCodeInput): string {
  if (!TXID_PATTERN.test(input.txid)) {
    throw new Error(
      "txid inválido: deve ter de 1 a 25 caracteres, apenas letras e dígitos (sem espaços, hífens ou acentos)",
    );
  }
  if (!input.pixKey || input.pixKey.length > 77) {
    throw new Error("Chave Pix inválida: vazia ou com mais de 77 caracteres");
  }
  const merchantAccount = tlv("00", "br.gov.bcb.pix") + tlv("01", input.pixKey);
  const additionalData = tlv("05", input.txid);
  const payloadWithoutCrc =
    tlv("00", "01") +
    tlv("26", merchantAccount) +
    tlv("52", "0000") +
    tlv("53", "986") +
    tlv("54", formatAmount(input.amountCents)) +
    tlv("58", "BR") +
    tlv("59", normalizeBrCodeText(input.receiverName, MAX_RECEIVER_NAME_LENGTH)) +
    tlv("60", normalizeBrCodeText(input.receiverCity, MAX_RECEIVER_CITY_LENGTH)) +
    tlv("62", additionalData) +
    "6304";
  return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
}

/** Decodifica um payload BR Code em campos (TLV), incluindo subcampos de 26 e 62. */
export function parseBrCode(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i + 4 <= payload.length) {
    const id = payload.slice(i, i + 2);
    const length = Number.parseInt(payload.slice(i + 2, i + 4), 10);
    if (!/^\d{2}$/.test(id) || Number.isNaN(length) || i + 4 + length > payload.length) {
      throw new Error(`Payload BR Code inválido na posição ${i} (campo ${id})`);
    }
    fields.set(id, payload.slice(i + 4, i + 4 + length));
    i += 4 + length;
  }
  if (i !== payload.length) {
    throw new Error("Payload BR Code inválido: bytes restantes após o último campo");
  }
  return fields;
}

/** Decodifica um campo composto (26 ou 62) em seus subcampos TLV. */
export function parseSubfields(value: string): Map<string, string> {
  return parseBrCode(value);
}

/** Valida um payload BR Code: estrutura TLV, campos obrigatórios e CRC16. */
export function validateBrCode(payload: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  try {
    const fields = parseBrCode(payload);
    for (const required of ["00", "26", "52", "53", "58", "59", "60", "63"]) {
      if (!fields.has(required)) errors.push(`campo obrigatório ${required} ausente`);
    }
    if (fields.get("00") !== "01") errors.push('campo 00 deve ser "01"');
    if (fields.get("53") !== "986") errors.push('campo 53 deve ser "986" (BRL)');
    if (fields.get("58") !== "BR") errors.push('campo 58 deve ser "BR"');
    const crcField = fields.get("63");
    // O campo 63 é sempre o último TLV: "63" + "04" + 4 hex = 8 caracteres
    // finais. NÃO usar lastIndexOf("6304"): se o próprio valor do CRC for
    // "6304", a última ocorrência cai dentro do valor e o CRC calculado passa
    // a incluir o CRC — falso "CRC inválido" (achado pelo fuzz A46 em
    // 11/12/2026: payload com CRC 6304 rejeitado; semente 1218819852).
    const crcIndex = payload.length - 8;
    if (crcField && crcIndex >= 0 && payload.slice(crcIndex, crcIndex + 4) === "6304") {
      const expected = crc16Ccitt(payload.slice(0, crcIndex + 4));
      if (crcField.toUpperCase() !== expected) {
        errors.push(`CRC16 inválido: esperado ${expected}, encontrado ${crcField}`);
      }
    }
    const merchant = fields.get("26");
    if (merchant) {
      const sub = parseSubfields(merchant);
      if (sub.get("00") !== "br.gov.bcb.pix") errors.push('subcampo 26-00 deve ser "br.gov.bcb.pix"');
      if (!sub.get("01")) errors.push("subcampo 26-01 (chave Pix) ausente");
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "payload inválido");
  }
  return { valid: errors.length === 0, errors };
}
