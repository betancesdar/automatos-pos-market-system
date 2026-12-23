/**
 * A4 HTML template optimised for dot-matrix / continuous-feed printers.
 * Uses monospace font, plain text layout, and browser print dialog.
 * Suitable for Epson LX-300/350, Citizen 120D, etc.
 */

export interface MatrixLineItem {
  qty: number;
  description: string;
  unitPrice: number;
  total: number;
}

export interface MatrixDocumentData {
  docType: 'FACTURA' | 'CONDUCE';
  docNumber: string;
  ncf?: string;
  date: string;
  businessName: string;
  businessRnc?: string;
  businessAddress?: string;
  businessPhone?: string;
  customerName?: string;
  customerRnc?: string;
  customerAddress?: string;
  items: MatrixLineItem[];
  subtotal: number;
  taxAmount?: number;
  taxLabel?: string;
  total: number;
  footer?: string;
  notes?: string;
}

const SEP = '─'.repeat(80);
const THIN = '·'.repeat(80);

function pad(text: string, width: number, align: 'left' | 'right' = 'left'): string {
  const s = String(text ?? '');
  if (s.length >= width) return s.slice(0, width);
  const pad = ' '.repeat(width - s.length);
  return align === 'right' ? pad + s : s + pad;
}

function fmt(n: number): string {
  return n.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function center(text: string, width = 80): string {
  const s = text.slice(0, width);
  const totalPad = width - s.length;
  const left = Math.floor(totalPad / 2);
  return ' '.repeat(left) + s;
}

export function buildMatrixDocument(data: MatrixDocumentData): string {
  const lines: string[] = [];

  const push = (...args: string[]) => lines.push(...args);

  push(
    center(data.businessName.toUpperCase()),
    ...(data.businessRnc ? [center(`RNC: ${data.businessRnc}`)] : []),
    ...(data.businessAddress ? [center(data.businessAddress)] : []),
    ...(data.businessPhone ? [center(`Tel: ${data.businessPhone}`)] : []),
    SEP,
    center(`${data.docType}  #${data.docNumber}`),
    ...(data.ncf ? [center(`NCF: ${data.ncf}`)] : []),
    center(`Fecha: ${data.date}`),
    SEP,
  );

  if (data.customerName) {
    push(
      `Cliente : ${data.customerName}`,
      ...(data.customerRnc ? [`RNC/Céd: ${data.customerRnc}`] : []),
      ...(data.customerAddress ? [`Direcc. : ${data.customerAddress}`] : []),
      THIN,
    );
  }

  // Table header
  push(
    `${pad('CANT', 6)} ${pad('DESCRIPCIÓN', 46)} ${pad('PRECIO', 10, 'right')} ${pad('TOTAL', 10, 'right')}`,
    THIN,
  );

  for (const item of data.items) {
    // Wrap long descriptions across lines
    const descChunks: string[] = [];
    let desc = item.description;
    while (desc.length > 46) {
      descChunks.push(desc.slice(0, 46));
      desc = desc.slice(46);
    }
    descChunks.push(desc);

    push(`${pad(String(item.qty), 6)} ${pad(descChunks[0] ?? '', 46)} ${pad(fmt(item.unitPrice), 10, 'right')} ${pad(fmt(item.total), 10, 'right')}`);
    for (let i = 1; i < descChunks.length; i++) {
      push(`${pad('', 7)}${descChunks[i]}`);
    }
  }

  push(SEP);

  const labelW = 68;
  push(`${pad('Subtotal', labelW)} ${pad(fmt(data.subtotal), 10, 'right')}`);
  if (data.taxAmount !== undefined) {
    push(`${pad(data.taxLabel ?? 'ITBIS (18%)', labelW)} ${pad(fmt(data.taxAmount), 10, 'right')}`);
  }
  push(
    THIN,
    `${pad('TOTAL', labelW)} ${pad(fmt(data.total), 10, 'right')}`,
    SEP,
  );

  if (data.notes) {
    push('', `Notas: ${data.notes}`, '');
  }

  if (data.footer) {
    push('', center(data.footer), '');
  }

  // Add cut marks (3 blank lines for tear-off)
  push('', '', '');

  const body = lines.map((l) => `<div>${l.replace(/ /g, '&nbsp;').replace(/─/g, '─').replace(/·/g, '·')}</div>`).join('\n');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>${data.docType} ${data.docNumber}</title>
  <style>
    @page {
      size: A4;
      margin: 10mm 8mm 5mm 8mm;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: 10pt;
      line-height: 1.25;
      color: #000;
      background: #fff;
      white-space: pre;
    }
    @media print {
      body { margin: 0; }
    }
  </style>
</head>
<body>${body}</body>
</html>`;
}

export function printMatrixDocument(data: MatrixDocumentData): void {
  const html = buildMatrixDocument(data);
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => { win.print(); }, 400);
}
