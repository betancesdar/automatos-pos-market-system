/**
 * Lector de tablas DBF (dBASE / Visual FoxPro) desde un Buffer en memoria.
 * No usa el sistema de archivos — recibe el buffer directamente del upload.
 *
 * Tipos soportados: C (texto), N/F (numérico ASCII), D (fecha YYYYMMDD),
 * L (lógico), T/@ (datetime FoxPro → se omite), M (memo → null).
 */

export interface DbfField {
  name: string;
  type: string;
  length: number;
  decimals: number;
}

export interface DbfInfo {
  version: number;
  recordCount: number;
  headerLength: number;
  recordLength: number;
  fields: DbfField[];
}

export type DbfRow = Record<string, string | number | boolean | Date | null>;

function readHeaderFromBuffer(buf: Buffer): DbfInfo {
  const version = buf[0];
  const recordCount = buf.readUInt32LE(4);
  const headerLength = buf.readUInt16LE(8);
  const recordLength = buf.readUInt16LE(10);

  const fields: DbfField[] = [];
  let offset = 32;
  while (offset < headerLength - 1 && offset + 32 <= buf.length) {
    if (buf[offset] === 0x0d) break;
    const name = buf
      .subarray(offset, offset + 11)
      .toString('latin1')
      .replace(/\0.*$/, '')
      .trim();
    if (!name) break;
    fields.push({
      name,
      type: String.fromCharCode(buf[offset + 11]),
      length: buf[offset + 16],
      decimals: buf[offset + 17],
    });
    offset += 32;
  }
  return { version, recordCount, headerLength, recordLength, fields };
}

function parseValue(
  raw: Buffer,
  field: DbfField,
): string | number | boolean | Date | null {
  const text = raw.toString('latin1').trim();
  switch (field.type) {
    case 'N':
    case 'F': {
      if (!text || text === '.' || text === '-') return 0;
      const n = Number(text.replace(/,/g, ''));
      return Number.isFinite(n) ? n : 0;
    }
    case 'D': {
      if (!/^\d{8}$/.test(text)) return null;
      const y = +text.slice(0, 4);
      const m = +text.slice(4, 6);
      const d = +text.slice(6, 8);
      if (!y || !m || !d) return null;
      return new Date(Date.UTC(y, m - 1, d));
    }
    case 'L':
      return /^[YyTt]$/.test(text);
    case 'M':
      return null; // memo requiere .FPT
    default:
      return text; // C y otros → texto
  }
}

/**
 * Itera los registros no borrados de un archivo DBF dado como Buffer.
 * Límite opcional para pruebas o preview.
 */
export function* readDbfBuffer(
  buf: Buffer,
  opts: { limit?: number } = {},
): Generator<DbfRow> {
  const info = readHeaderFromBuffer(buf);
  const { headerLength, recordLength, fields } = info;
  let pos = headerLength;
  let yielded = 0;

  while (pos + recordLength <= buf.length) {
    const flag = buf[pos];
    if (flag === 0x1a) break; // EOF marker
    if (flag !== 0x2a) {
      // No borrado
      const row: DbfRow = {};
      let f = pos + 1;
      for (const field of fields) {
        row[field.name] = parseValue(buf.subarray(f, f + field.length), field);
        f += field.length;
      }
      yield row;
      yielded++;
      if (opts.limit && yielded >= opts.limit) return;
    }
    pos += recordLength;
  }
}

export const S = (v: unknown): string =>
  v == null ? '' : String(v).trim();

export const NUM = (v: unknown): number => {
  const n =
    typeof v === 'number' ? v : Number(S(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export function getDbfRecordCount(buf: Buffer): number {
  if (buf.length < 8) return 0;
  return buf.readUInt32LE(4);
}
