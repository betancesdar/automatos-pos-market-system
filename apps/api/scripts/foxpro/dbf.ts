/**
 * Lector de tablas DBF (dBASE / Visual FoxPro) sin dependencias externas.
 *
 * Soporta los tipos de campo que usan las tablas del sistema viejo:
 *   C (texto), N/F (numérico ASCII), D (fecha YYYYMMDD), L (lógico), T/@ (datetime),
 *   M (memo → se omite el contenido: requiere el .FPT, que no siempre está).
 *
 * Los numéricos en FoxPro se guardan como texto ASCII ("975.00"), así que
 * parseFloat funciona directo. El texto se decodifica en latin-1 (los acentos
 * del español — Ñ, á — se ven bien).
 */
import { openSync, readSync, fstatSync, closeSync } from 'fs';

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

function decodeLatin1(buf: Buffer): string {
  return buf.toString('latin1');
}

export function readDbfInfo(path: string): DbfInfo {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(32);
    readSync(fd, header, 0, 32, 0);
    const version = header[0];
    const recordCount = header.readUInt32LE(4);
    const headerLength = header.readUInt16LE(8);
    const recordLength = header.readUInt16LE(10);

    const fields: DbfField[] = [];
    let offset = 32;
    const fieldBuf = Buffer.alloc(32);
    while (offset < headerLength - 1) {
      readSync(fd, fieldBuf, 0, 32, offset);
      if (fieldBuf[0] === 0x0d) break; // terminador
      const name = fieldBuf.subarray(0, 11).toString('latin1').replace(/\0.*$/, '').trim();
      if (!name) break;
      fields.push({
        name,
        type: String.fromCharCode(fieldBuf[11]),
        length: fieldBuf[16],
        decimals: fieldBuf[17],
      });
      offset += 32;
    }
    return { version, recordCount, headerLength, recordLength, fields };
  } finally {
    closeSync(fd);
  }
}

function parseValue(raw: Buffer, field: DbfField): string | number | boolean | Date | null {
  const text = decodeLatin1(raw).trim();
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
    case 'M': // memo: necesita el .FPT; devolvemos el texto crudo (suele ser puntero)
      return null;
    default:
      return text; // C y otros → texto
  }
}

/**
 * Itera los registros NO borrados de una tabla DBF, decodificando cada campo.
 * Lee por bloques para no cargar archivos de cientos de MB en memoria.
 */
export function* readDbfRows(path: string, opts: { limit?: number } = {}): Generator<DbfRow> {
  const info = readDbfInfo(path);
  const fd = openSync(path, 'r');
  try {
    const total = fstatSync(fd).size;
    const recLen = info.recordLength;
    const CHUNK_RECORDS = 2000;
    const chunkBytes = recLen * CHUNK_RECORDS;
    let pos = info.headerLength;
    let yielded = 0;

    while (pos < total) {
      const toRead = Math.min(chunkBytes, total - pos);
      const buf = Buffer.alloc(toRead);
      const got = readSync(fd, buf, 0, toRead, pos);
      if (got <= 0) break;
      pos += got;

      for (let i = 0; i + recLen <= got; i += recLen) {
        const flag = buf[i];
        if (flag === 0x2a) continue; // '*' borrado
        if (flag === 0x1a) return; // EOF marker
        const row: DbfRow = {};
        let f = i + 1;
        for (const field of info.fields) {
          row[field.name] = parseValue(buf.subarray(f, f + field.length), field);
          f += field.length;
        }
        yield row;
        yielded++;
        if (opts.limit && yielded >= opts.limit) return;
      }
    }
  } finally {
    closeSync(fd);
  }
}

export const S = (v: unknown): string => (v == null ? '' : String(v).trim());
export const NUM = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(S(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
