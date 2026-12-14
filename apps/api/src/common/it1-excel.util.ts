/**
 * Generador del Excel oficial IT-1 (versión 2021 DGII).
 * Produce dos hojas: "Anexo A" e "IT-1", con el mismo layout
 * del formulario oficial, listo para presentar a la DGII.
 */
import { Workbook, Worksheet } from 'exceljs';

export interface IT1ExcelData {
  // Datos generales
  rnc: string;
  razonSocial: string;
  nombreComercial: string;
  correo?: string;
  telefono?: string;
  periodo: string;       // e.g. "Noviembre/2026"
  fechaLimite: string;   // e.g. "20/12/2026"

  // Anexo A – Sección II (NCF counts y montos)
  ncf: {
    b01: { count: number; monto: number };  // Crédito Fiscal
    b02: { count: number; monto: number };  // Consumidor Final
    b03: { count: number; monto: number };  // Nota Débito
    b04: { count: number; monto: number };  // Nota Crédito
    b12: { count: number; monto: number };  // Reg. Único Ingresos
    b14: { count: number; monto: number };  // Reg. Especiales
    b15: { count: number; monto: number };  // Gubernamental
    b16: { count: number; monto: number };  // Exportaciones
    otros: { count: number; monto: number };
  };

  // Anexo A – Sección III (tipo de venta, montos con ITBIS)
  ventas: { totalConItbis: number };

  // Anexo A – Sección V (retenciones)
  retenciones: number; // c33 total

  // Anexo A – Sección VII (comisionistas) – campos editables
  c39TF: number; c39Monto: number;
  c40TF: number; c40Monto: number;

  // Anexo A – Sección VIII
  c44: number;

  // Anexo A – Sección IX (ITBIS pagado en compras)
  itbisComprasLocales: number;

  // IT-1 – Sección II (no gravadas editables)
  c2: number; c3: number; c4: number; c5: number; c8: number;

  // IT-1 – Sección II (gravadas)
  c11: number;  // Operaciones gravadas 18%

  // IT-1 – Sección III (liquidación)
  c16: number;  // ITBIS cobrado 18%
  c21: number;  // Total ITBIS cobrado
  c22: number;  // ITBIS pagado compras locales (= Anexo A c56)
  c25: number;  // Total ITBIS deducible
  c26: number;  // Impuesto a pagar
  c27: number;  // Saldo a favor
  c28: number;  // Saldo compensables (editable)
  c29: number;  // Saldo a favor anterior (editable)
  c30: number;  // Total pagos computables retenciones
  c31: number;  // Total pagos computables a cuenta (editable)
  c32: number;  // Compensaciones (editable)
  c33: number;  // Diferencia a pagar (calculado)
  c34: number;  // Nuevo saldo a favor (calculado)

  // IT-1 – Sección IV (penalidades)
  c35pct: number; c35: number;
  c36pct: number; c36: number;
  c37: number;

  // IT-1 – Total general
  totalGeneral: number;
}

// ─── Colores / estilos ─────────────────────────────────────────────────────
const BRAND  = '1E3A5F';   // azul oscuro Automatos
const HEADER = 'D6E4F0';   // azul claro para filas de encabezado de sección
const HI     = 'EBF5FB';   // azul muy claro para filas totales
const EDIT   = 'EBF5EC';   // verde muy claro para campos editables
const WHITE  = 'FFFFFF';

function money(n: number) {
  return n === 0 ? '' : n.toFixed(2);
}

function styleSectionHeader(ws: Worksheet, row: number, cols: number) {
  for (let c = 1; c <= cols; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HEADER } };
    cell.font = { bold: true, size: 10, color: { argb: 'FF' + BRAND } };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFBDD7EE' } },
    };
  }
}

function styleDataRow(ws: Worksheet, row: number, cols: number, isTotal = false, isEditable = false) {
  for (let c = 1; c <= cols; c++) {
    const cell = ws.getCell(row, c);
    if (isTotal) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HI } };
      cell.font = { bold: true, size: 9 };
    } else if (isEditable) {
      const fgColor = c >= 3 ? { argb: 'FF' + EDIT } : { argb: 'FF' + WHITE };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor };
    } else {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + WHITE } };
      cell.font = { size: 9 };
    }
    cell.border = {
      bottom: { style: 'hair', color: { argb: 'FFD0D0D0' } },
    };
  }
}

function setCasilla(ws: Worksheet, row: number, num: number | string, label: string, value: number | null, isTotal = false, isEditable = false) {
  styleDataRow(ws, row, 6, isTotal, isEditable);
  ws.getCell(row, 1).value = num;
  ws.getCell(row, 1).alignment = { horizontal: 'center' };
  ws.getCell(row, 1).font = { size: 8, bold: true, color: { argb: 'FF888888' } };
  ws.getCell(row, 2).value = label;
  ws.getCell(row, 2).alignment = { wrapText: true, vertical: 'middle' };
  if (value !== null) {
    ws.getCell(row, 6).value = value === 0 ? null : value;
    ws.getCell(row, 6).numFmt = '#,##0.00';
    ws.getCell(row, 6).alignment = { horizontal: 'right' };
  }
}

function setCasillaDouble(ws: Worksheet, row: number, num: number, label: string, tf: number, monto: number, isEditable = false) {
  styleDataRow(ws, row, 6, false, isEditable);
  ws.getCell(row, 1).value = num;
  ws.getCell(row, 1).alignment = { horizontal: 'center' };
  ws.getCell(row, 1).font = { size: 8, bold: true, color: { argb: 'FF888888' } };
  ws.getCell(row, 2).value = label;
  ws.getCell(row, 2).alignment = { wrapText: true, vertical: 'middle' };
  ws.getCell(row, 5).value = tf === 0 ? null : tf;
  ws.getCell(row, 5).numFmt = '#,##0.00';
  ws.getCell(row, 5).alignment = { horizontal: 'right' };
  ws.getCell(row, 6).value = monto === 0 ? null : monto;
  ws.getCell(row, 6).numFmt = '#,##0.00';
  ws.getCell(row, 6).alignment = { horizontal: 'right' };
}

function setCasilla4(ws: Worksheet, row: number, num: number, label: string, local: number, servicios: number, importaciones: number, isTotal = false) {
  for (let c = 1; c <= 6; c++) {
    const cell = ws.getCell(row, c);
    if (isTotal) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HI } };
      cell.font = { bold: true, size: 9 };
    } else {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + WHITE } };
      cell.font = { size: 9 };
    }
    cell.border = { bottom: { style: 'hair', color: { argb: 'FFD0D0D0' } } };
  }
  ws.getCell(row, 1).value = num;
  ws.getCell(row, 1).alignment = { horizontal: 'center' };
  ws.getCell(row, 1).font = { size: 8, bold: true, color: { argb: 'FF888888' } };
  ws.getCell(row, 2).value = label;
  ws.getCell(row, 2).alignment = { wrapText: true, vertical: 'middle' };
  ws.getCell(row, 3).value = local === 0 ? null : local;
  ws.getCell(row, 3).numFmt = '#,##0.00'; ws.getCell(row, 3).alignment = { horizontal: 'right' };
  ws.getCell(row, 4).value = servicios === 0 ? null : servicios;
  ws.getCell(row, 4).numFmt = '#,##0.00'; ws.getCell(row, 4).alignment = { horizontal: 'right' };
  ws.getCell(row, 5).value = importaciones === 0 ? null : importaciones;
  ws.getCell(row, 5).numFmt = '#,##0.00'; ws.getCell(row, 5).alignment = { horizontal: 'right' };
  const total = local + servicios + importaciones;
  ws.getCell(row, 6).value = total === 0 ? null : total;
  ws.getCell(row, 6).numFmt = '#,##0.00'; ws.getCell(row, 6).alignment = { horizontal: 'right' };
}

function addSectionTitle(ws: Worksheet, row: number, label: string, cols = 6): number {
  ws.mergeCells(row, 1, row, cols);
  const cell = ws.getCell(row, 1);
  cell.value = label;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND } };
  cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(row).height = 18;
  return row + 1;
}

function addSubHeader(ws: Worksheet, row: number, label: string, cols = 6): number {
  ws.mergeCells(row, 1, row, cols);
  const cell = ws.getCell(row, 1);
  cell.value = label;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HEADER } };
  cell.font = { bold: true, size: 9, italic: true, color: { argb: 'FF' + BRAND } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 2 };
  ws.getRow(row).height = 15;
  return row + 1;
}

// ── Hoja 1: Anexo A ────────────────────────────────────────────────────────
function buildAnexoA(wb: Workbook, d: IT1ExcelData) {
  const ws = wb.addWorksheet('Anexo A');
  ws.views = [{ showGridLines: false }];
  ws.properties.defaultRowHeight = 14;

  ws.columns = [
    { width: 5 },   // A: número casilla
    { width: 60 },  // B: descripción
    { width: 14 },  // C: col 3
    { width: 14 },  // D: col 4
    { width: 14 },  // E: Total facturado / Importaciones
    { width: 16 },  // F: Monto / Total
  ];

  let r = 1;

  // Título principal
  ws.mergeCells(r, 1, r, 6);
  const title = ws.getCell(r, 1);
  title.value = 'IT-1 — Versión 2021 — Automatos ERP';
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND } };
  title.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = 24;
  r++;

  ws.getRow(r).height = 6; r++;

  // Datos generales
  r = addSectionTitle(ws, r, 'I.   Datos generales');

  const addDato = (label: string, value: string) => {
    styleDataRow(ws, r, 6);
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 1).font = { bold: true, size: 9 };
    ws.mergeCells(r, 3, r, 6);
    ws.getCell(r, 3).value = value;
    ws.getCell(r, 3).font = { size: 9 };
    return r + 1;
  };

  r = addDato('RNC/Cédula:', d.rnc || '—');
  r = addDato('Razón Social:', d.razonSocial);
  r = addDato('Nombre Comercial:', d.nombreComercial);
  if (d.correo) r = addDato('Correo:', d.correo);
  r = addDato('Teléfono:', d.telefono || '—');
  r = addDato('Período (Mes/Año):', d.periodo);
  r = addDato('Fecha límite:', d.fechaLimite);
  r = addDato('Tipo de declaración:', 'Normal');

  ws.getRow(r).height = 6; r++;

  // Sección II
  r = addSectionTitle(ws, r, 'II.   Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de NCF');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r, 1).value = '#';
  ws.getCell(r, 2).value = 'OPERACIONES';
  ws.getCell(r, 5).value = 'Cantidad';
  ws.getCell(r, 6).value = 'Monto';
  [1,2,5,6].forEach(c => { ws.getCell(r,c).font = { bold: true, size: 9 }; ws.getCell(r,c).alignment = { horizontal: c>=5?'right':'left', vertical:'middle' }; });
  r++;

  const ncf = d.ncf;
  const ncfRows: [number, string, number, number][] = [
    [1,  'Comprobantes válidos para crédito fiscal (01 y 31)', ncf.b01.count, ncf.b01.monto],
    [2,  'Comprobantes consumo (02 y 32)',                     ncf.b02.count, ncf.b02.monto],
    [3,  'Comprobantes nota de débito (03 y 33)',              ncf.b03.count, ncf.b03.monto],
    [4,  'Comprobantes nota de crédito (04 y 34)',             ncf.b04.count, ncf.b04.monto],
    [5,  'Comprobantes registro único de ingresos (12)',       ncf.b12.count, ncf.b12.monto],
    [6,  'Comprobantes registro regímenes especiales (14 y 44)', ncf.b14.count, ncf.b14.monto],
    [7,  'Comprobantes gubernamentales (15 y 45)',             ncf.b15.count, ncf.b15.monto],
    [8,  'Comprobantes para exportaciones (16 y 46)',          ncf.b16.count, ncf.b16.monto],
    [9,  'Otras operaciones (Positivas)',                      ncf.otros.count, ncf.otros.monto],
    [10, 'Otras operaciones (Negativas)',                      0, 0],
  ];
  for (const [num, label, count, monto] of ncfRows) {
    styleDataRow(ws, r, 6);
    ws.getCell(r, 1).value = num; ws.getCell(r, 1).alignment = { horizontal: 'center' }; ws.getCell(r, 1).font = { size: 8, bold: true, color: { argb: 'FF888888' } };
    ws.getCell(r, 2).value = label; ws.getCell(r, 2).font = { size: 9 };
    ws.getCell(r, 5).value = count === 0 ? null : count; ws.getCell(r, 5).alignment = { horizontal: 'right' }; ws.getCell(r, 5).font = { size: 9 };
    ws.getCell(r, 6).value = monto === 0 ? null : monto; ws.getCell(r, 6).numFmt = '#,##0.00'; ws.getCell(r, 6).alignment = { horizontal: 'right' }; ws.getCell(r, 6).font = { size: 9 };
    r++;
  }
  // Total c11
  const totalCount = Object.values(ncf).reduce((s, v) => s + (v as {count:number}).count, 0);
  const totalMonto = Object.values(ncf).reduce((s, v) => s + (v as {monto:number}).monto, 0);
  styleDataRow(ws, r, 6, true);
  ws.getCell(r,1).value = 11; ws.getCell(r,1).alignment = { horizontal:'center' }; ws.getCell(r,1).font = { size:8, bold:true, color:{argb:'FF'+BRAND} };
  ws.getCell(r,2).value = 'TOTAL DE OPERACIONES';
  ws.getCell(r,5).value = totalCount === 0 ? null : totalCount; ws.getCell(r,5).alignment={horizontal:'right'};
  ws.getCell(r,6).value = totalMonto === 0 ? null : totalMonto; ws.getCell(r,6).numFmt='#,##0.00'; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;

  ws.getRow(r).height = 4; r++;

  // Sección III
  r = addSectionTitle(ws, r, 'III.   Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de venta (Monto total incluyendo impuestos)');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value = 'OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,6).value = 'Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  for (const [num, label] of [[12,'Efectivo'],[13,'Cheque / Transferencia'],[14,'Tarjeta débito / crédito'],[15,'A crédito'],[16,'Bonos o certificado de regalo'],[17,'Permutas'],[18,'Otras formas de venta']]) {
    setCasilla(ws, r, num as number, label as string, 0); r++;
  }
  setCasilla(ws, r, 19, 'TOTAL DE OPERACIONES', d.ventas.totalConItbis, true); r++;

  ws.getRow(r).height = 4; r++;

  // Sección IV
  r = addSectionTitle(ws, r, 'IV.   Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de ingreso');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,6).value='Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  setCasilla(ws, r, 20, 'Ingreso por operaciones (No Financieros)', d.ventas.totalConItbis); r++;
  setCasilla(ws, r, 21, 'Ingresos financieros', 0); r++;
  setCasilla(ws, r, 22, 'Ingresos Extraordinarios', 0); r++;
  setCasilla(ws, r, 23, 'Ingresos por arrendamiento', 0); r++;
  setCasilla(ws, r, 24, 'Ingresos por ventas de activos depreciables', 0); r++;
  setCasilla(ws, r, 25, 'Otros ingresos', 0); r++;
  setCasilla(ws, r, 26, 'TOTAL DE OPERACIONES', d.ventas.totalConItbis, true); r++;

  ws.getRow(r).height = 4; r++;

  // Sección V
  r = addSectionTitle(ws, r, 'V.   Pagos computables por retenciones/percepción');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,6).value='Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  setCasilla(ws, r, 27, 'Pagos computables por retenciones (Norma No. 08-04)', 0); r++;
  setCasilla(ws, r, 28, 'Pagos computables por ventas de pasajes de transporte aéreo (Norma No. 02-05) (BSP-IATA)', 0); r++;
  setCasilla(ws, r, 29, 'Pagos computables por otras retenciones (Norma No. 02-05)', d.retenciones); r++;
  setCasilla(ws, r, 30, 'Pagos computables por ventas de paquetes de alojamiento y ocupación', 0); r++;
  setCasilla(ws, r, 31, 'Crédito por retención realizada por entidades del estado', 0); r++;
  setCasilla(ws, r, 32, 'Pagos computables por ITBIS percibido', 0); r++;
  setCasilla(ws, r, 33, 'TOTAL PAGOS COMPUTABLE POR RETENCIÓN/PERCEPCIÓN', d.retenciones, true); r++;

  ws.getRow(r).height = 4; r++;

  // Sección VI
  r = addSectionTitle(ws, r, 'VI.   Operaciones de constructoras');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,5).value='Total facturado'; ws.getCell(r,5).font={bold:true,size:9}; ws.getCell(r,5).alignment={horizontal:'right'};
  ws.getCell(r,6).value='Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  setCasillaDouble(ws, r, 34, 'Dirección técnica (Art. 4 Norma 07-07)', 0, 0); r++;
  setCasillaDouble(ws, r, 35, 'Contrato de administración (Art. 4 Párrafo I, Norma 07-07)', 0, 0); r++;
  setCasillaDouble(ws, r, 36, 'Asesorías/Honorarios', 0, 0); r++;
  setCasillaDouble(ws, r, 37, 'Total operaciones constructoras', 0, 0, false); r++;
  setCasilla(ws, r, 38, 'Operaciones no sujetas a ITBIS por servicios de construcción', 0); r++;

  ws.getRow(r).height = 4; r++;

  // Sección VII
  r = addSectionTitle(ws, r, 'VII.   Operaciones de comisionistas');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,5).value='Total facturado'; ws.getCell(r,5).font={bold:true,size:9}; ws.getCell(r,5).alignment={horizontal:'right'};
  ws.getCell(r,6).value='Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  setCasillaDouble(ws, r, 39, 'Venta de bienes por comisión', d.c39TF, d.c39Monto, true); r++;
  setCasillaDouble(ws, r, 40, 'Venta de servicios en nombre de terceros', d.c40TF, d.c40Monto, true); r++;
  setCasillaDouble(ws, r, 41, 'Total de operaciones comisionistas', d.c39TF + d.c40TF, d.c39Monto + d.c40Monto); r++;
  setCasilla(ws, r, 42, 'Operaciones no sujetas a ITBIS por comisiones', d.c39Monto + d.c40Monto); r++;

  ws.getRow(r).height = 4; r++;

  // Sección VIII
  r = addSectionTitle(ws, r, 'VIII.   Datos informativos');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,6).value='Monto'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  setCasilla(ws, r, 43, 'Total notas de crédito emitidas con más de treinta (30) días desde la facturación (Art. 338 CT)', 0); r++;
  setCasilla(ws, r, 44, 'Total facturas en comprobantes fiscales para regímenes especiales (Proviene del formato 606)', d.c44, false, true); r++;

  ws.getRow(r).height = 4; r++;

  // Sección IX
  r = addSectionTitle(ws, r, 'IX.   ITBIS Pagado');
  styleSectionHeader(ws, r, 6);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,3).value='Compras locales'; ws.getCell(r,3).font={bold:true,size:9}; ws.getCell(r,3).alignment={horizontal:'right'};
  ws.getCell(r,4).value='Servicios'; ws.getCell(r,4).font={bold:true,size:9}; ws.getCell(r,4).alignment={horizontal:'right'};
  ws.getCell(r,5).value='Importaciones'; ws.getCell(r,5).font={bold:true,size:9}; ws.getCell(r,5).alignment={horizontal:'right'};
  ws.getCell(r,6).value='Total'; ws.getCell(r,6).font={bold:true,size:9}; ws.getCell(r,6).alignment={horizontal:'right'};
  r++;
  r = addSubHeader(ws, r, 'A) No deducible (llevado al costo / gasto)');
  setCasilla4(ws, r, 45, 'En operaciones de productores de bienes o servicios exentos', 0, 0, 0); r++;
  setCasilla4(ws, r, 46, 'A incluir en activos (categoría 1)', 0, 0, 0); r++;
  setCasilla4(ws, r, 47, 'Otros ITBIS pagados no deducibles', 0, 0, 0); r++;
  setCasilla4(ws, r, 48, 'TOTAL ITBIS NO DEDUCIBLES', 0, 0, 0, true); r++;
  r = addSubHeader(ws, r, 'B) Deducible');
  setCasilla4(ws, r, 49, 'En la producción y/o venta de bienes exportados', 0, 0, 0); r++;
  setCasilla4(ws, r, 50, 'En la producción y/o venta de bienes gravados', d.itbisComprasLocales, 0, 0); r++;
  setCasilla4(ws, r, 51, 'En la prestación de servicios gravados', 0, 0, 0); r++;
  setCasilla4(ws, r, 52, 'TOTAL ITBIS DEDUCIBLE NO SUJETO A PROPORCIONALIDAD', d.itbisComprasLocales, 0, 0, true); r++;
  r = addSubHeader(ws, r, 'C) ITBIS sujeto a proporcionalidad');
  setCasilla4(ws, r, 53, 'ITBIS sujeto a proporcionalidad', 0, 0, 0); r++;
  setCasilla4(ws, r, 54, 'Coeficiente de proporcionalidad', 0, 0, 0); r++;
  setCasilla4(ws, r, 55, 'ITBIS admitido por aplicación de proporcionalidad', 0, 0, 0); r++;
  setCasilla4(ws, r, 56, 'TOTAL ITBIS DEDUCIBLE', d.itbisComprasLocales, 0, 0, true); r++;
}

// ── Hoja 2: IT-1 ──────────────────────────────────────────────────────────
function buildIT1(wb: Workbook, d: IT1ExcelData) {
  const ws = wb.addWorksheet('IT-1');
  ws.views = [{ showGridLines: false }];
  ws.properties.defaultRowHeight = 14;

  ws.columns = [
    { width: 5 },   // A: número casilla
    { width: 65 },  // B: descripción
    { width: 8 },   // C: % (penalidades)
    { width: 18 },  // D: Monto
  ];

  let r = 1;

  // Título
  ws.mergeCells(r, 1, r, 4);
  const title = ws.getCell(r, 1);
  title.value = 'IT-1 — Versión 2021 — Automatos ERP';
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BRAND } };
  title.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = 24;
  r++;

  ws.getRow(r).height = 6; r++;

  // Datos generales
  r = addSectionTitle(ws, r, 'I.   Datos generales', 4);

  const addDato4 = (label: string, value: string) => {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r, c).fill = { type:'pattern', pattern:'solid', fgColor:{argb:'FF'+WHITE} };
      ws.getCell(r, c).border = { bottom:{style:'hair',color:{argb:'FFD0D0D0'}} };
    }
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = label; ws.getCell(r, 1).font = { bold: true, size: 9 };
    ws.mergeCells(r, 3, r, 4);
    ws.getCell(r, 3).value = value; ws.getCell(r, 3).font = { size: 9 };
    return r + 1;
  };
  r = addDato4('RNC/Cédula:', d.rnc || '—');
  r = addDato4('Razón Social:', d.razonSocial);
  r = addDato4('Nombre Comercial:', d.nombreComercial);
  r = addDato4('Período (Mes/Año):', d.periodo);
  r = addDato4('Fecha límite:', d.fechaLimite);
  r = addDato4('Tipo de declaración:', 'Normal');

  ws.getRow(r).height = 6; r++;

  const addSec4 = (label: string) => { r = addSectionTitle(ws, r, label, 4); };
  const addSub4 = (label: string) => { r = addSubHeader(ws, r, label, 4); };

  const setRow4 = (num: number | string, label: string, value: number | null, isTotal = false, isEditable = false) => {
    for (let c = 1; c <= 4; c++) {
      const cell = ws.getCell(r, c);
      if (isTotal) {
        cell.fill = { type:'pattern', pattern:'solid', fgColor:{argb:'FF'+HI} };
        cell.font = { bold: true, size: 9 };
      } else if (isEditable) {
        cell.fill = { type:'pattern', pattern:'solid', fgColor:{argb: c===4 ? 'FF'+EDIT : 'FF'+WHITE} };
        cell.font = { size: 9 };
      } else {
        cell.fill = { type:'pattern', pattern:'solid', fgColor:{argb:'FF'+WHITE} };
        cell.font = { size: 9 };
      }
      cell.border = { bottom:{style:'hair',color:{argb:'FFD0D0D0'}} };
    }
    ws.getCell(r,1).value = num; ws.getCell(r,1).alignment={horizontal:'center'}; ws.getCell(r,1).font={size:8,bold:true,color:{argb:'FF888888'}};
    ws.getCell(r,2).value = label; ws.getCell(r,2).alignment={wrapText:true,vertical:'middle'};
    if (value !== null) {
      ws.getCell(r,4).value = value === 0 ? null : value;
      ws.getCell(r,4).numFmt = '#,##0.00';
      ws.getCell(r,4).alignment = { horizontal: 'right' };
    }
    r++;
  };

  // II. Ingreso por operaciones
  addSec4('II.   Ingreso por operaciones');
  styleSectionHeader(ws, r, 4);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,4).value='Monto'; ws.getCell(r,4).font={bold:true,size:9}; ws.getCell(r,4).alignment={horizontal:'right'};
  r++;
  setRow4(1, 'Total de operaciones del periodo', d.ventas.totalConItbis, true);
  addSub4('A) No gravadas');
  setRow4(2,  'Ingresos por exportaciones de bienes segun Art. 342 CT', d.c2, false, true);
  setRow4(3,  'Ingresos por exportaciones de servicios según Art. 344 CT y Art. 14. Reglamento 293-11', d.c3, false, true);
  setRow4(4,  'Ingresos por ventas locales de bienes o servicios exentos Art 343 y Art 344 CT', d.c4, false, true);
  setRow4(5,  'Ingresos por ventas de bienes o servicios exentos por destino', d.c5, false, true);
  setRow4(6,  'No sujetas a ITBIS por servicios de construcción', 0);
  setRow4(7,  'No sujetas a ITBIS por comisiones', d.c39Monto + d.c40Monto);
  setRow4(8,  'Ingresos por ventas locales de bienes exentos según Art. 343 CT', d.c8, false, true);
  setRow4(9,  'TOTAL DE INGRESOS POR OPERACIONES NO GRAVADAS', d.c2 + d.c3 + d.c4 + d.c5 + d.c8 + d.c39Monto + d.c40Monto, true);
  addSub4('B) Gravadas');
  setRow4(10, 'TOTAL DE INGRESOS POR OPERACIONES GRAVADAS', d.c11, true);
  setRow4(11, 'Operaciones gravadas al 18%', d.c11);
  setRow4(12, 'Operaciones gravadas al 16% (Ley No. 690-16)', 0);
  setRow4(13, 'Operaciones gravadas al 9% (Ley No. 690-16)', 0);
  setRow4(14, 'Operaciones gravadas al 8% (Ley No. 690-16)', 0);
  setRow4(15, 'Operaciones gravadas por ventas de activos depreciables (Categoría 2 y 3)', 0);

  ws.getRow(r).height = 4; r++;

  // III. Liquidación
  addSec4('III.   Liquidación');
  styleSectionHeader(ws, r, 4);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,4).value='Monto'; ws.getCell(r,4).font={bold:true,size:9}; ws.getCell(r,4).alignment={horizontal:'right'};
  r++;
  setRow4(16, 'ITBIS cobrado (18% de la casilla 11)', d.c16);
  setRow4(17, 'ITBIS cobrado (16% de la casilla 12)', 0);
  setRow4(18, 'ITBIS cobrado (9% de la casilla 13) (Ley No 690-16)', 0);
  setRow4(19, 'ITBIS cobrado (8% de la casilla 14) (Ley No 690-16)', 0);
  setRow4(20, 'ITBIS cobrado por ventas de activos depreciables (Categoría 2 y 3) (18% de la casilla 15)', 0);
  setRow4(21, 'TOTAL DE ITBIS COBRADO', d.c21, true);
  setRow4(22, 'ITBIS pagado en compras locales (Proviene de la casilla 56 del anexo A)', d.c22);
  setRow4(23, 'ITBIS pagado por servicios deducibles (Proviene de la casilla 56 del anexo A)', 0);
  setRow4(24, 'ITBIS pagado en importaciones (Proviene de la casilla 56 del anexo A)', 0);
  setRow4(25, 'TOTAL ITBIS DEDUCIBLE', d.c25, true);
  setRow4(26, 'Impuestos a pagar (si el valor de las casillas 21-25 es positivo)', d.c26);
  setRow4(27, 'Saldo a favor (si el valor de las casillas 25-21 es positivo)', d.c27);
  setRow4(28, 'Saldo compensables autorizados (otros impuestos) y/o reembolso', d.c28, false, true);
  setRow4(29, 'Saldo a favor anterior', d.c29, false, true);
  setRow4(30, 'Total de pagos computables por retenciones (Proviene de la casilla 33 del Anexo A)', d.c30);
  setRow4(31, 'Total de pagos computables a cuenta', d.c31, false, true);
  setRow4(32, 'Compensaciones y/o reembolso autorizados', d.c32, false, true);
  setRow4(33, 'DIFERENCIA A PAGAR', d.c33, true);
  setRow4(34, 'NUEVO SALDO A FAVOR', d.c34, true);

  ws.getRow(r).height = 4; r++;

  // IV. Penalidades
  addSec4('IV.   Penalidades');
  styleSectionHeader(ws, r, 4);
  ws.getCell(r,2).value='OPERACIONES'; ws.getCell(r,2).font={bold:true,size:9};
  ws.getCell(r,3).value='%'; ws.getCell(r,3).font={bold:true,size:9}; ws.getCell(r,3).alignment={horizontal:'center'};
  ws.getCell(r,4).value='Monto'; ws.getCell(r,4).font={bold:true,size:9}; ws.getCell(r,4).alignment={horizontal:'right'};
  r++;

  const setPenalidad = (num: number, label: string, pct: number, monto: number) => {
    for (let c = 1; c <= 4; c++) {
      ws.getCell(r,c).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+WHITE}};
      ws.getCell(r,c).font={size:9};
      ws.getCell(r,c).border={bottom:{style:'hair',color:{argb:'FFD0D0D0'}}};
    }
    ws.getCell(r,1).value=num; ws.getCell(r,1).alignment={horizontal:'center'}; ws.getCell(r,1).font={size:8,bold:true,color:{argb:'FF888888'}};
    ws.getCell(r,2).value=label; ws.getCell(r,2).alignment={wrapText:true};
    if (pct > 0) { ws.getCell(r,3).value=pct; ws.getCell(r,3).numFmt='0.00"%"'; ws.getCell(r,3).alignment={horizontal:'center'}; }
    if (monto > 0) { ws.getCell(r,4).value=monto; ws.getCell(r,4).numFmt='#,##0.00'; ws.getCell(r,4).alignment={horizontal:'right'}; }
    r++;
  };
  setPenalidad(35, 'Recargos', d.c35pct, d.c35);
  setPenalidad(36, 'Intereses indemnizatorios', d.c36pct, d.c36);
  setPenalidad(37, 'Sanciones', 0, d.c37);

  ws.getRow(r).height = 4; r++;

  // V. Monto a pagar
  addSec4('V.   Monto a pagar');
  setRow4(38, 'TOTAL A PAGAR', d.c33 + d.c35 + d.c36 + d.c37, true);
  addSub4('A) ITBIS retenido / ITBIS percibido');
  setRow4(39, 'Servicios sujetos a retención persona física', 0);
  setRow4(40, 'Servicios sujetos a retención entidades no lucrativas (Según norma No. 01-11)', 0);
  setRow4(41, 'Total servicios sujetos a retención a personas físicas y entidades no lucrativas', 0, true);
  setRow4(42, 'Servicios sujetos a retención sociedades (Norma No. 07-09)', 0);
  setRow4(43, 'Servicios sujetos a retención sociedades (Norma No. 02-05 y 07-07)', 0);
  setRow4(44, 'Bienes o servicios sujetos a retención a contribuyentes acogidos al RST (Operaciones gravadas al 18%)', 0);
  setRow4(45, 'Bienes o servicios sujetos a retención a contribuyentes acogidos al RST (Operaciones gravadas al 16%)', 0);
  setRow4(46, 'Total bienes o servicios sujetos a retención a contribuyentes acogidos al RST', 0, true);
  setRow4(47, 'Bienes sujetos a retención de comprobantes de compras (Operaciones Gravadas al 18%) (Norma No. 08-10 y 05-19)', 0);
  setRow4(48, 'Bienes sujetos a retención de comprobantes de compras (Operaciones Gravadas al 16%) (Norma No. 08-10 y 05-19)', 0);
  setRow4(49, 'Total de bienes sujetos a retención comprobantes compras', 0, true);
  setRow4(50, 'ITBIS por servicios sujetos a retención personas físicas y entidades no lucrativas', 0);
  setRow4(51, 'ITBIS por servicios sujetos a retención sociedades (Norma No. 07-09)', 0);
  setRow4(52, 'ITBIS por servicios sujetos a retención sociedades (Norma No. 02-05 y 07-07)', 0);
  setRow4(53, 'ITBIS retenido a contribuyentes acogidos al RST (18% de la casilla 44)', 0);
  setRow4(54, 'ITBIS retenido a contribuyentes acogidos al RST (16% de la casilla 45)', 0);
  setRow4(55, 'Total ITBIS retenido a contribuyentes acogidos al RST', 0, true);
  setRow4(56, 'ITBIS por bienes sujetos a retención de comprobantes de compra (18% de la casilla 47) (Norma 08-10 y 05-19)', 0);
  setRow4(57, 'ITBIS por bienes sujetos a retención de comprobantes de compra (16% de la casilla 48) (Norma 08-10 y 05-19)', 0);
  setRow4(58, 'Total por bienes sujetos a retención comprobantes de compra', 0, true);
  setRow4(59, 'Total ITBIS percibido en venta', 0, true);
  setRow4(60, 'Impuesto a pagar', 0);
  setRow4(61, 'Pagos computables a cuenta', 0);
  setRow4(62, 'Diferencia a pagar', 0);
  setRow4(63, 'Nuevo saldo a favor', 0);
  addSub4('B) Penalidades');
  setRow4(64, 'Recargos', 0);
  setRow4(65, 'Interés indemnizatorio', 0);
  setRow4(66, 'Sanciones', 0);
  addSub4('C) Monto a pagar');
  setRow4(67, 'Total monto a pagar', 0, true);

  ws.getRow(r).height = 6; r++;

  // Total general
  for (let c = 1; c <= 4; c++) {
    ws.getCell(r,c).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+BRAND}};
    ws.getCell(r,c).font={bold:true,size:11,color:{argb:'FFFFFFFF'}};
  }
  ws.getCell(r,1).value='68'; ws.getCell(r,1).alignment={horizontal:'center'};
  ws.getCell(r,2).value='TOTAL GENERAL'; ws.getCell(r,2).alignment={horizontal:'left',indent:1};
  ws.getCell(r,4).value = d.totalGeneral === 0 ? null : d.totalGeneral;
  ws.getCell(r,4).numFmt='#,##0.00'; ws.getCell(r,4).alignment={horizontal:'right'};
  ws.getRow(r).height = 20;
}

// ── Función principal exportada ────────────────────────────────────────────
export async function buildIT1Excel(d: IT1ExcelData): Promise<Buffer> {
  const wb = new Workbook();
  wb.creator = 'Automatos ERP';
  wb.lastModifiedBy = 'Automatos ERP';
  wb.created = new Date();
  wb.modified = new Date();

  buildAnexoA(wb, d);
  buildIT1(wb, d);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}
