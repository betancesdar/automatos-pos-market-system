import { apiFetch } from './api';
import { escapeHtml } from './print';

export interface DocTemplateConfig {
  font: string;
  fontSize: 'small' | 'medium' | 'large';
  color: string;
  header: { logo: boolean; name: boolean; address: boolean; email: boolean; phone: boolean };
  items: { image: boolean; discount: boolean; tax: boolean };
  totalInWords: boolean;
  footer: { terms: string; notes: string };
}

export const DEFAULT_TEMPLATE_CONFIG: DocTemplateConfig = {
  font: 'Inter', fontSize: 'medium', color: '#4f46e5',
  header: { logo: true, name: true, address: true, email: true, phone: true },
  items: { image: false, discount: false, tax: true },
  totalInWords: false,
  footer: { terms: '', notes: '' },
};

interface TenantInfo { name?: string; commercialName?: string; rnc?: string; address?: string | null; phone?: string | null; receiptLogoUrl?: string | null }
interface Template { id: string; docType: string; isDefault: boolean; config: DocTemplateConfig }

export interface DocItem { name: string; desc?: string; price: number; qty: number; discountPct?: number; taxPct?: number; total: number }
export interface DocData {
  docLabel: string;
  number: string;
  date: string;
  dueDate?: string | null;
  client?: { name?: string | null; doc?: string | null };
  ncf?: string | null;
  items: DocItem[];
  subtotal: number;
  itbis: number;
  total: number;
  totalInWords?: string;
}

const SIZE_PX: Record<string, number> = { small: 12.5, medium: 13.5, large: 15.5 };
const money = (n: number) => `RD$ ${n.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fontStack = (f: string) => (f === 'Inter' ? "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : f);

/** Obtiene la plantilla preferida del tipo (o la primera); null si no hay ninguna. */
async function loadTemplate(tenantId: string, docType: string): Promise<DocTemplateConfig | null> {
  try {
    const rows = await apiFetch<Template[]>(`/templates?docType=${docType}`, tenantId);
    const chosen = rows.find((r) => r.isDefault) ?? rows[0];
    if (!chosen) return null;
    return { ...DEFAULT_TEMPLATE_CONFIG, ...chosen.config, header: { ...DEFAULT_TEMPLATE_CONFIG.header, ...chosen.config.header }, items: { ...DEFAULT_TEMPLATE_CONFIG.items, ...chosen.config.items }, footer: { ...DEFAULT_TEMPLATE_CONFIG.footer, ...chosen.config.footer } };
  } catch { return null; }
}

export function buildDocumentHtml(config: DocTemplateConfig, tenant: TenantInfo, data: DocData): string {
  const company = tenant.commercialName || tenant.name || 'Mi Negocio';
  const base = SIZE_PX[config.fontSize] ?? 13.5;
  const c = config.color;
  const h = config.header;
  const it = config.items;

  const headRight = [
    tenant.rnc ? `RNC: ${escapeHtml(tenant.rnc)}` : '',
    h.address && tenant.address ? escapeHtml(tenant.address) : '',
    h.phone && tenant.phone ? escapeHtml(tenant.phone) : '',
  ].filter(Boolean).join('<br>');

  const cols = (it.image ? 1 : 0) + 4 + (it.discount ? 1 : 0) + (it.tax ? 1 : 0);
  const rows = data.items.map((item) => `
    <tr>
      ${it.image ? '<td><div class="thumb"></div></td>' : ''}
      <td><strong>${escapeHtml(item.name)}</strong>${item.desc ? `<div class="muted">${escapeHtml(item.desc)}</div>` : ''}</td>
      <td class="num">${money(item.price)}</td>
      <td class="num">${item.qty}</td>
      ${it.discount ? `<td class="num">${item.discountPct ?? 0}%</td>` : ''}
      ${it.tax ? `<td class="num">${item.taxPct ?? 18}%</td>` : ''}
      <td class="num">${money(item.total)}</td>
    </tr>`).join('');

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(data.docLabel)} ${escapeHtml(data.number)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: ${fontStack(config.font)}; font-size: ${base}px; color: #334155; margin: 0; padding: 40px; }
    .doc { max-width: 760px; margin: auto; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${c}; padding-bottom: 14px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 56px; width: 56px; object-fit: contain; }
    .company { font-size: ${base + 7}px; font-weight: 700; color: ${c}; }
    .head-right { text-align: right; font-size: ${base - 2}px; color: #64748b; }
    .info { display: flex; justify-content: space-between; margin-top: 16px; }
    .docno { text-align: right; } .docno .t { font-weight: 700; color: ${c}; } .docno .n { font-size: ${base + 4}px; font-weight: 700; }
    .muted { color: #94a3b8; font-size: ${base - 2}px; }
    table { width: 100%; border-collapse: collapse; margin-top: 18px; }
    th { text-align: left; font-size: ${base - 3}px; text-transform: uppercase; color: #94a3b8; border-bottom: 1px solid #e2e8f0; padding: 6px 4px; }
    td { padding: 8px 4px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .thumb { height: 34px; width: 34px; border-radius: 4px; background: #f1f5f9; }
    .words { margin-top: 10px; background: #f8fafc; padding: 6px 10px; border-radius: 6px; font-size: ${base - 2}px; color: #64748b; }
    .totals { margin-top: 16px; display: flex; justify-content: flex-end; }
    .totals .box { width: 240px; }
    .totals .row { display: flex; justify-content: space-between; padding: 2px 0; }
    .totals .grand { border-top: 1px solid #e2e8f0; margin-top: 4px; padding-top: 6px; font-weight: 700; font-size: ${base + 3}px; }
    .totals .grand span:last-child { color: ${c}; }
    .foot { margin-top: 26px; border-top: 1px solid #e2e8f0; padding-top: 14px; font-size: ${base - 2}px; color: #64748b; }
    .foot h4 { margin: 0 0 2px; color: #475569; font-size: ${base - 1}px; }
    .foot .blk { margin-bottom: 10px; }
    @media print { body { padding: 0; } }
  </style></head><body>
  <div class="doc">
    <div class="head">
      <div class="brand">
        ${h.logo && tenant.receiptLogoUrl ? `<img src="${escapeHtml(tenant.receiptLogoUrl)}" alt="logo">` : ''}
        ${h.name ? `<div class="company">${escapeHtml(company)}</div>` : ''}
      </div>
      <div class="head-right">${headRight}</div>
    </div>
    <div class="info">
      <div>
        ${data.client?.name ? `<div><span class="muted">Cliente:</span> <strong>${escapeHtml(data.client.name)}</strong></div>` : ''}
        ${data.client?.doc ? `<div><span class="muted">Documento:</span> ${escapeHtml(data.client.doc)}</div>` : ''}
        ${data.ncf ? `<div><span class="muted">NCF:</span> ${escapeHtml(data.ncf)}</div>` : ''}
      </div>
      <div class="docno">
        <div class="t">${escapeHtml(data.docLabel)}</div>
        <div class="n">No. ${escapeHtml(data.number)}</div>
        <div class="muted">Fecha: ${new Date(data.date).toLocaleDateString('es-DO')}</div>
        ${data.dueDate ? `<div class="muted">Vence: ${new Date(data.dueDate).toLocaleDateString('es-DO')}</div>` : ''}
      </div>
    </div>
    <table>
      <thead><tr>
        ${it.image ? '<th>Imagen</th>' : ''}
        <th>Concepto</th><th class="num">Precio</th><th class="num">Cant.</th>
        ${it.discount ? '<th class="num">Desc.</th>' : ''}
        ${it.tax ? '<th class="num">ITBIS</th>' : ''}
        <th class="num">Importe</th>
      </tr></thead>
      <tbody>${rows || `<tr><td colspan="${cols}" class="muted" style="text-align:center;padding:24px">Sin líneas</td></tr>`}</tbody>
    </table>
    ${config.totalInWords && data.totalInWords ? `<div class="words">${escapeHtml(data.totalInWords)}</div>` : ''}
    <div class="totals"><div class="box">
      <div class="row"><span class="muted">Subtotal</span><span class="num">${money(data.subtotal)}</span></div>
      ${it.tax ? `<div class="row"><span class="muted">ITBIS (18%)</span><span class="num">${money(data.itbis)}</span></div>` : ''}
      <div class="row grand"><span>Total</span><span>${money(data.total)}</span></div>
    </div></div>
    ${(config.footer.terms || config.footer.notes) ? `<div class="foot">
      ${config.footer.terms ? `<div class="blk"><h4>Términos y condiciones:</h4>${escapeHtml(config.footer.terms)}</div>` : ''}
      ${config.footer.notes ? `<div class="blk"><h4>Notas:</h4>${escapeHtml(config.footer.notes)}</div>` : ''}
    </div>` : ''}
  </div>
  <script>window.onload=function(){setTimeout(function(){window.print()},150)}</script>
  </body></html>`;
}

// ── Conduce (delivery note / packing slip) ────────────────────────────────────

export interface ConduceItem { description: string; sku?: string | null; qty: number; unit?: string | null; delivered: boolean }
export interface ConduceData {
  number: string;
  date: string;
  invoiceRef?: string | null;
  client: { name: string; doc?: string | null; address?: string | null; phone?: string | null };
  deliveryAddress?: string | null;
  items: ConduceItem[];
  notes?: string | null;
}

export function buildConduceHtml(config: DocTemplateConfig, tenant: TenantInfo, data: ConduceData): string {
  const company = tenant.commercialName || tenant.name || 'Mi Negocio';
  const c = config.color;
  const base = { small: 12.5, medium: 13.5, large: 15.5 }[config.fontSize] ?? 13.5;
  const h = config.header;

  const rows = data.items.map((item) => `
    <tr>
      ${item.sku ? `<td>${escapeHtml(item.sku)}</td>` : '<td class="muted">—</td>'}
      <td>${escapeHtml(item.description)}</td>
      <td class="num">${item.qty}</td>
      <td>${escapeHtml(item.unit ?? 'Und.')}</td>
      <td class="center"><span class="check">${item.delivered ? '✓' : '□'}</span></td>
    </tr>`).join('');

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Conduce No. ${escapeHtml(data.number)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, system-ui, sans-serif; font-size: ${base}px; color: #334155; margin: 0; padding: 40px; }
    .doc { max-width: 760px; margin: auto; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid ${c}; padding-bottom: 14px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 52px; width: 52px; object-fit: contain; }
    .company { font-size: ${base + 7}px; font-weight: 700; color: ${c}; }
    .head-right { text-align: right; font-size: ${base - 2}px; color: #64748b; }
    .title-bar { display: flex; justify-content: space-between; align-items: center; margin-top: 18px; background: ${c}10; border-left: 4px solid ${c}; padding: 10px 14px; border-radius: 0 8px 8px 0; }
    .title-bar .label { font-size: ${base + 3}px; font-weight: 700; color: ${c}; letter-spacing: -0.02em; }
    .title-bar .num { font-size: ${base + 5}px; font-weight: 800; color: ${c}; font-variant-numeric: tabular-nums; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 16px; }
    .info-block { }
    .info-block .lbl { font-size: ${base - 3}px; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; margin-bottom: 2px; }
    .info-block .val { font-weight: 600; color: #1e293b; font-size: ${base}px; }
    .muted { color: #94a3b8; font-size: ${base - 1}px; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
    th { text-align: left; font-size: ${base - 3}px; text-transform: uppercase; color: #94a3b8; border-bottom: 2px solid ${c}30; padding: 7px 6px; }
    td { padding: 10px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .center { text-align: center; }
    .check { font-size: ${base + 4}px; color: #16a34a; }
    .sig-row { display: flex; gap: 40px; margin-top: 48px; }
    .sig { flex: 1; border-top: 1px solid #cbd5e1; padding-top: 6px; font-size: ${base - 2}px; color: #64748b; }
    .foot { margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 12px; font-size: ${base - 2}px; color: #94a3b8; text-align: center; }
    @media print { body { padding: 0; } }
  </style></head><body>
  <div class="doc">
    <div class="head">
      <div class="brand">
        ${h.logo && tenant.receiptLogoUrl ? `<img src="${escapeHtml(tenant.receiptLogoUrl)}" alt="logo">` : ''}
        ${h.name ? `<div class="company">${escapeHtml(company)}</div>` : ''}
      </div>
      <div class="head-right">
        ${tenant.rnc ? `RNC: ${escapeHtml(tenant.rnc)}<br>` : ''}
        ${h.address && tenant.address ? `${escapeHtml(tenant.address)}<br>` : ''}
        ${h.phone && tenant.phone ? escapeHtml(tenant.phone) : ''}
      </div>
    </div>
    <div class="title-bar">
      <span class="label">CONDUCE DE ENTREGA</span>
      <span class="num">No. ${escapeHtml(data.number)}</span>
    </div>
    <div class="info-grid">
      <div class="info-block">
        <div class="lbl">Cliente</div>
        <div class="val">${escapeHtml(data.client.name)}</div>
        ${data.client.doc ? `<div class="muted">${escapeHtml(data.client.doc)}</div>` : ''}
        ${data.client.phone ? `<div class="muted">Tel: ${escapeHtml(data.client.phone)}</div>` : ''}
      </div>
      <div class="info-block">
        <div class="lbl">Fecha de entrega</div>
        <div class="val">${new Date(data.date).toLocaleDateString('es-DO')}</div>
        ${data.invoiceRef ? `<div class="muted">Factura: No. ${escapeHtml(data.invoiceRef)}</div>` : ''}
      </div>
      ${data.deliveryAddress ? `
      <div class="info-block" style="grid-column:1/-1">
        <div class="lbl">Dirección de entrega</div>
        <div class="val">${escapeHtml(data.deliveryAddress)}</div>
      </div>` : ''}
    </div>
    <table>
      <thead><tr>
        <th style="width:90px">SKU / Ref.</th>
        <th>Descripción</th>
        <th class="num" style="width:60px">Cant.</th>
        <th style="width:70px">Unidad</th>
        <th class="center" style="width:70px">Recibido</th>
      </tr></thead>
      <tbody>${rows || `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">Sin ítems</td></tr>`}</tbody>
    </table>
    ${data.notes ? `<div style="margin-top:16px;background:#f8fafc;border-radius:8px;padding:10px 14px;font-size:${base - 1}px;color:#475569"><strong>Notas:</strong> ${escapeHtml(data.notes)}</div>` : ''}
    <div class="sig-row">
      <div class="sig">Preparado por</div>
      <div class="sig">Despachado por</div>
      <div class="sig">Recibido conforme — Firma y fecha</div>
    </div>
    <div class="foot">Generado por Automatos · ${new Date().toLocaleDateString('es-DO')}</div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.print()},150)}</script>
  </body></html>`;
}

// ── Orden de servicio ─────────────────────────────────────────────────────────

export interface ServiceOrderItem { description: string; qty: number; unitPrice: number; total: number }
export interface ServiceOrderData {
  number: string;
  date: string;
  dueDate?: string | null;
  client: { name: string; doc?: string | null; phone?: string | null; email?: string | null };
  serviceType?: string | null;
  technician?: string | null;
  items: ServiceOrderItem[];
  subtotal: number;
  tax: number;
  total: number;
  status?: string | null;
  notes?: string | null;
  terms?: string | null;
}

export function buildServiceOrderHtml(config: DocTemplateConfig, tenant: TenantInfo, data: ServiceOrderData): string {
  const company = tenant.commercialName || tenant.name || 'Mi Negocio';
  const c = config.color;
  const base = { small: 12.5, medium: 13.5, large: 15.5 }[config.fontSize] ?? 13.5;
  const h = config.header;
  const money = (n: number) => `RD$ ${n.toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

  const statusColors: Record<string, string> = {
    'Pendiente': '#f59e0b', 'En proceso': '#3b82f6', 'Completada': '#16a34a',
    'Cancelada': '#ef4444', 'Entregada': '#8b5cf6',
  };
  const statusColor = data.status ? (statusColors[data.status] ?? '#64748b') : '#64748b';

  const rows = data.items.map((item) => `
    <tr>
      <td>${escapeHtml(item.description)}</td>
      <td class="num">${item.qty}</td>
      <td class="num">${money(item.unitPrice)}</td>
      <td class="num">${money(item.total)}</td>
    </tr>`).join('');

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Orden de Servicio No. ${escapeHtml(data.number)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, system-ui, sans-serif; font-size: ${base}px; color: #334155; margin: 0; padding: 40px; }
    .doc { max-width: 760px; margin: auto; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid ${c}; padding-bottom: 14px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 52px; width: 52px; object-fit: contain; }
    .company { font-size: ${base + 7}px; font-weight: 700; color: ${c}; }
    .head-right { text-align: right; font-size: ${base - 2}px; color: #64748b; }
    .meta { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 18px; }
    .meta-left .title { font-size: ${base + 5}px; font-weight: 800; color: ${c}; letter-spacing: -0.02em; }
    .meta-left .num { font-size: ${base}px; color: #64748b; }
    .meta-right { text-align: right; }
    .status-badge { display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: ${base - 1}px; font-weight: 700; color: white; background: ${statusColor}; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 18px; background: #f8fafc; border-radius: 10px; padding: 14px 16px; }
    .info-block .lbl { font-size: ${base - 3}px; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; margin-bottom: 2px; }
    .info-block .val { font-weight: 600; color: #1e293b; }
    .muted { color: #94a3b8; font-size: ${base - 1}px; }
    table { width: 100%; border-collapse: collapse; margin-top: 18px; }
    th { text-align: left; font-size: ${base - 3}px; text-transform: uppercase; color: #94a3b8; border-bottom: 2px solid ${c}30; padding: 7px 6px; }
    td { padding: 10px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .totals { margin-top: 14px; display: flex; justify-content: flex-end; }
    .totals .box { width: 240px; }
    .totals .row { display: flex; justify-content: space-between; padding: 3px 0; font-size: ${base - 1}px; color: #475569; }
    .totals .grand { border-top: 2px solid ${c}40; margin-top: 6px; padding-top: 8px; font-weight: 700; font-size: ${base + 3}px; color: ${c}; }
    .sig-row { display: flex; gap: 40px; margin-top: 48px; }
    .sig { flex: 1; border-top: 1px solid #cbd5e1; padding-top: 6px; font-size: ${base - 2}px; color: #64748b; }
    .terms { margin-top: 20px; background: #f8fafc; border-radius: 8px; padding: 10px 14px; font-size: ${base - 2}px; color: #475569; }
    .foot { margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 12px; font-size: ${base - 2}px; color: #94a3b8; text-align: center; }
    @media print { body { padding: 0; } }
  </style></head><body>
  <div class="doc">
    <div class="head">
      <div class="brand">
        ${h.logo && tenant.receiptLogoUrl ? `<img src="${escapeHtml(tenant.receiptLogoUrl)}" alt="logo">` : ''}
        ${h.name ? `<div class="company">${escapeHtml(company)}</div>` : ''}
      </div>
      <div class="head-right">
        ${tenant.rnc ? `RNC: ${escapeHtml(tenant.rnc)}<br>` : ''}
        ${h.address && tenant.address ? `${escapeHtml(tenant.address)}<br>` : ''}
        ${h.phone && tenant.phone ? escapeHtml(tenant.phone) : ''}
      </div>
    </div>
    <div class="meta">
      <div class="meta-left">
        <div class="title">ORDEN DE SERVICIO</div>
        <div class="num">No. ${escapeHtml(data.number)}</div>
      </div>
      <div class="meta-right">
        ${data.status ? `<div class="status-badge">${escapeHtml(data.status)}</div>` : ''}
      </div>
    </div>
    <div class="info-grid">
      <div class="info-block">
        <div class="lbl">Cliente</div>
        <div class="val">${escapeHtml(data.client.name)}</div>
        ${data.client.doc ? `<div class="muted">${escapeHtml(data.client.doc)}</div>` : ''}
        ${data.client.phone ? `<div class="muted">Tel: ${escapeHtml(data.client.phone)}</div>` : ''}
        ${data.client.email ? `<div class="muted">${escapeHtml(data.client.email)}</div>` : ''}
      </div>
      <div class="info-block">
        <div class="lbl">Fecha de orden</div>
        <div class="val">${new Date(data.date).toLocaleDateString('es-DO')}</div>
        ${data.dueDate ? `<div class="muted">Entrega: ${new Date(data.dueDate).toLocaleDateString('es-DO')}</div>` : ''}
        ${data.serviceType ? `<div class="muted">Tipo: ${escapeHtml(data.serviceType)}</div>` : ''}
        ${data.technician ? `<div class="muted">Técnico: ${escapeHtml(data.technician)}</div>` : ''}
      </div>
    </div>
    <table>
      <thead><tr>
        <th>Servicio / Concepto</th>
        <th class="num" style="width:60px">Cant.</th>
        <th class="num" style="width:100px">Precio unit.</th>
        <th class="num" style="width:100px">Total</th>
      </tr></thead>
      <tbody>${rows || `<tr><td colspan="4" class="muted" style="text-align:center;padding:24px">Sin ítems</td></tr>`}</tbody>
    </table>
    <div class="totals"><div class="box">
      <div class="row"><span>Subtotal</span><span>${money(data.subtotal)}</span></div>
      <div class="row"><span>ITBIS (18%)</span><span>${money(data.tax)}</span></div>
      <div class="row grand"><span>Total</span><span>${money(data.total)}</span></div>
    </div></div>
    ${data.notes ? `<div class="terms"><strong>Notas:</strong> ${escapeHtml(data.notes)}</div>` : ''}
    ${data.terms ? `<div class="terms"><strong>Términos:</strong> ${escapeHtml(data.terms)}</div>` : ''}
    <div class="sig-row">
      <div class="sig">Técnico responsable</div>
      <div class="sig">Supervisado por</div>
      <div class="sig">Recibido conforme — Firma y fecha</div>
    </div>
    <div class="foot">Generado por Automatos · ${new Date().toLocaleDateString('es-DO')}</div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.print()},150)}</script>
  </body></html>`;
}

/**
 * Imprime un documento del negocio usando la plantilla preferida del tipo
 * (o un formato por defecto si el comercio no ha creado ninguna).
 */
export async function printBusinessDocument(tenantId: string, docType: string, data: DocData): Promise<void> {
  // Abrir la ventana PRIMERO (dentro del gesto del clic) para no activar el bloqueo de pop-ups.
  const win = window.open('', '_blank', 'width=820,height=1000');
  if (!win) { alert('Habilita las ventanas emergentes para imprimir.'); return; }
  win.document.write('<p style="font-family:system-ui,sans-serif;padding:40px;color:#64748b">Generando documento…</p>');
  const [config, tenant] = await Promise.all([
    loadTemplate(tenantId, docType),
    apiFetch<TenantInfo>('/tenant', tenantId).catch(() => ({} as TenantInfo)),
  ]);
  const cfg = config ?? DEFAULT_TEMPLATE_CONFIG;
  win.document.open();
  win.document.write(buildDocumentHtml(cfg, tenant, data));
  win.document.close();
}
