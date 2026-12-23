'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';

type TaxTab = 'taxes' | 'retentions' | 'reports' | 'advanced';

const tabs: { key: TaxTab; label: string }[] = [
  { key: 'taxes',      label: 'Impuestos' },
  { key: 'retentions', label: 'Retenciones' },
  { key: 'reports',    label: 'Reportes Fiscales' },
  { key: 'advanced',   label: 'Configuración Avanzada' },
];

export interface FiscalConfig {
  enabledTaxCodes: string[];
  defaultTaxPercentage: number;
  applyIsrRetention: boolean;
  isrRetentionPct: number;
  applyItbisRetention: boolean;
  itbisRetentionPct: number;
  enabledDgiiFormats: string[];
  defaultExportFormat: string;
  fiscalCloseAlertDays: number | null;
  ncfWarningThreshold: number;
  strictNcfValidation: boolean;
  fiscalYearStartMonth: number;
  autoVoidOnReturn: boolean;
}

const DEFAULTS: FiscalConfig = {
  enabledTaxCodes: ['ITBIS_18', 'EXENTO'],
  defaultTaxPercentage: 18,
  applyIsrRetention: false,
  isrRetentionPct: 10,
  applyItbisRetention: false,
  itbisRetentionPct: 30,
  enabledDgiiFormats: ['606', '607', '608', 'IT1', '623'],
  defaultExportFormat: 'txt',
  fiscalCloseAlertDays: null,
  ncfWarningThreshold: 50,
  strictNcfValidation: true,
  fiscalYearStartMonth: 1,
  autoVoidOnReturn: false,
};

/* ── shared primitives ───────────────────────────────────────────── */
function SectionCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4">
        <h4 className="text-sm font-bold text-slate-900">{title}</h4>
        {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-slate-100 py-3 first:pt-0 last:border-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800">{label}</p>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-indigo-600' : 'bg-slate-200'}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

function Badge({ label, color }: { label: string; color: 'indigo' | 'emerald' | 'amber' | 'slate' }) {
  const cls = { indigo: 'bg-indigo-50 text-indigo-700', emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', slate: 'bg-slate-100 text-slate-600' }[color];
  return <span className={`rounded px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>;
}

/* ── Shared pagination ───────────────────────────────────────────── */
function TablePagination({ total, page, perPage, onPage, onPerPage }: {
  total: number; page: number; perPage: number;
  onPage: (p: number) => void; onPerPage: (n: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, total);
  const goTo = (p: number) => { if (p >= 1 && p <= totalPages) onPage(p); };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm text-slate-500">
      <div className="flex items-center gap-2">
        <span>Ítems por página:</span>
        <select value={perPage} onChange={(e) => { onPerPage(Number(e.target.value)); onPage(1); }}
          className="rounded-lg border border-slate-200 px-2 py-1 text-sm outline-none focus:border-indigo-400">
          {[10, 20, 30].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="text-slate-400">{from}–{to} de {total}</span>
      </div>
      <div className="flex items-center gap-2">
        <span>Página</span>
        <input type="number" min={1} max={totalPages} value={page}
          onChange={(e) => goTo(Number(e.target.value))}
          className="w-12 rounded-lg border border-slate-200 px-2 py-1 text-center text-sm outline-none focus:border-indigo-400" />
        <span>de {totalPages}</span>
        <button disabled={page === 1} onClick={() => goTo(page - 1)}
          className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40 hover:bg-slate-50">&lt;</button>
        <button disabled={page >= totalPages} onClick={() => goTo(page + 1)}
          className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40 hover:bg-slate-50">&gt;</button>
      </div>
    </div>
  );
}

/* ── Tax table types & constants ─────────────────────────────────── */
interface Tax {
  id: string;
  nombre: string;
  tipo: string;
  porcentaje: number;
  impuestoAcreditable: boolean;
  cuentaContableVentas: string;
  cuentaContableCompras: string;
  descripcion: string | null;
  activo: boolean;
}

const TAX_TIPOS = ['ITBIS', 'ISC', 'PropinalLegal', 'ExentoE', 'NoFacturable', 'CDT', 'Otro'] as const;
const TAX_TIPO_LABELS: Record<string, string> = {
  ITBIS: 'ITBIS', ISC: 'ISC', PropinalLegal: 'Propina legal',
  ExentoE: 'Exento (E)', NoFacturable: 'No Facturable', CDT: 'CDT', Otro: 'Otro',
};
const CC_VENTAS = [
  'Impuestos por pagar', 'Impuesto a las ventas por pagar', 'ITBIS por pagar',
  'ISC por pagar', 'Propinas por pagar', 'Otros tipos de impuesto por pagar',
];
const CC_COMPRAS = [
  'Impuestos por pagar', 'Impuesto a las ventas por pagar', 'ITBIS por pagar',
  'ISC por pagar', 'Propinas por pagar', 'Impuestos a favor', 'ITBIS a favor',
  'ISC a favor', 'Otro tipo de impuesto por pagar', 'Otro tipo de impuesto a favor',
];

const EMPTY_FORM = {
  nombre: '', tipo: 'ITBIS', porcentaje: 18, impuestoAcreditable: true,
  cuentaContableVentas: 'ITBIS por pagar', cuentaContableCompras: 'ITBIS a favor',
  descripcion: '',
};

/* ── Tax Modal ───────────────────────────────────────────────────── */
function TaxModal({ tax, onClose, onSave }: {
  tax: Tax | null;
  onClose: () => void;
  onSave: (data: typeof EMPTY_FORM) => Promise<void>;
}) {
  const [form, setForm] = useState(tax ? {
    nombre: tax.nombre, tipo: tax.tipo, porcentaje: tax.porcentaje,
    impuestoAcreditable: tax.impuestoAcreditable,
    cuentaContableVentas: tax.cuentaContableVentas,
    cuentaContableCompras: tax.cuentaContableCompras,
    descripcion: tax.descripcion ?? '',
  } : { ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const f = (k: string, v: unknown) => setForm((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    setSaving(true);
    setError('');
    try { await onSave(form); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error guardando'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 className="text-base font-bold text-slate-900">{tax ? 'Editar impuesto' : 'Nuevo impuesto'}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">✕</button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5" style={{ maxHeight: '70vh' }}>
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Nombre *</label>
            <input value={form.nombre} onChange={(e) => f('nombre', e.target.value)} placeholder="Nombre del impuesto"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Tipo *</label>
              <select value={form.tipo} onChange={(e) => f('tipo', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                {TAX_TIPOS.map((t) => <option key={t} value={t}>{TAX_TIPO_LABELS[t]}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje *</label>
              <div className="relative">
                <input type="number" min="0" max="100" step="0.01" value={form.porcentaje}
                  onChange={(e) => f('porcentaje', Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-7 text-sm outline-none focus:border-indigo-500" />
                <span className="absolute right-3 top-2 text-sm text-slate-400">%</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-slate-700">Impuesto acreditable</span>
              <div className="group relative">
                <span className="cursor-help rounded-full bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">?</span>
                <div className="pointer-events-none absolute bottom-6 left-0 z-10 w-64 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  Desactiva esta opción solo si el impuesto aumentará el valor del costo
                </div>
              </div>
            </div>
            <Toggle checked={form.impuestoAcreditable} onChange={(v) => f('impuestoAcreditable', v)} />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable ventas *</label>
            <select value={form.cuentaContableVentas} onChange={(e) => f('cuentaContableVentas', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
              {CC_VENTAS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable compras *</label>
            <select value={form.cuentaContableCompras} onChange={(e) => f('cuentaContableCompras', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
              {CC_COMPRAS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Descripción</label>
            <textarea value={form.descripcion} onChange={(e) => f('descripcion', e.target.value)} rows={2}
              className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <button onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button onClick={submit} disabled={saving}
            className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Tab: Impuestos ──────────────────────────────────────────────── */
function TaxesTab({ tenantId }: { tenantId: string }) {
  const [taxes, setTaxes] = useState<Tax[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<{ open: boolean; tax: Tax | null }>({ open: false, tax: null });
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    try { setTaxes(await apiFetch<Tax[]>('/tenant/taxes', tenantId)); }
    catch { /* silent */ }
    finally { setLoading(false); }
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const filtered = taxes.filter((t) =>
    t.nombre.toLowerCase().includes(search.toLowerCase()) ||
    TAX_TIPO_LABELS[t.tipo]?.toLowerCase().includes(search.toLowerCase())
  );
  const total = filtered.length;
  const paged = filtered.slice((page - 1) * perPage, page * perPage);

  const handleSave = async (data: typeof EMPTY_FORM) => {
    if (modal.tax) {
      const updated = await apiFetch<Tax>(`/tenant/taxes/${modal.tax.id}`, tenantId, { method: 'PUT', body: JSON.stringify(data) });
      setTaxes((s) => s.map((t) => t.id === updated.id ? updated : t));
    } else {
      const created = await apiFetch<Tax>('/tenant/taxes', tenantId, { method: 'POST', body: JSON.stringify(data) });
      setTaxes((s) => [...s, created]);
    }
  };

  const handleToggle = async (tax: Tax) => {
    setMenuOpen(null);
    const updated = await apiFetch<Tax>(`/tenant/taxes/${tax.id}/toggle`, tenantId, { method: 'PATCH' });
    setTaxes((s) => s.map((t) => t.id === updated.id ? updated : t));
  };

  const handleDelete = async (tax: Tax) => {
    setMenuOpen(null);
    if (!confirm(`¿Eliminar "${tax.nombre}"?`)) return;
    await apiFetch(`/tenant/taxes/${tax.id}`, tenantId, { method: 'DELETE' });
    setTaxes((s) => s.filter((t) => t.id !== tax.id));
  };

  return (
    <div>
      {modal.open && (
        <TaxModal tax={modal.tax} onClose={() => setModal({ open: false, tax: null })} onSave={handleSave} />
      )}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h4 className="text-base font-bold text-slate-900">Impuestos</h4>
          <button onClick={() => setModal({ open: true, tax: null })}
            className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500">
            + Nuevo impuesto
          </button>
        </div>
        {/* Search */}
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative">
            <span className="absolute left-3 top-2.5 text-slate-400">🔍</span>
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Buscar" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400" />
          </div>
        </div>
        {/* Table */}
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">Cargando…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Nombre</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Porcentaje</th>
                  <th className="px-4 py-3">Imp. acreditable</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-4 py-3">Activo</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {paged.length === 0 ? (
                  <tr><td colSpan={7} className="py-10 text-center text-sm text-slate-400">Sin resultados</td></tr>
                ) : paged.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-800">{t.nombre}</td>
                    <td className="px-4 py-3 text-slate-600">{TAX_TIPO_LABELS[t.tipo] ?? t.tipo}</td>
                    <td className="px-4 py-3 text-slate-700">{Number(t.porcentaje).toFixed(2)}%</td>
                    <td className="px-4 py-3 text-slate-600">{t.impuestoAcreditable ? 'Sí' : 'No'}</td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-slate-500">{t.descripcion ?? '—'}</td>
                    <td className="px-4 py-3">
                      {t.activo
                        ? <span className="inline-flex items-center justify-center rounded-full border-2 border-emerald-500 p-0.5 text-emerald-500">✓</span>
                        : <span className="text-xs text-slate-400">Inactivo</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="relative">
                        <button onClick={() => setMenuOpen(menuOpen === t.id ? null : t.id)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">⋮</button>
                        {menuOpen === t.id && (
                          <div className="absolute right-0 z-20 mt-1 w-36 rounded-xl border border-slate-100 bg-white py-1 shadow-xl">
                            <button onClick={() => { setMenuOpen(null); setModal({ open: true, tax: t }); }}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">✏ Editar</button>
                            <button onClick={() => handleToggle(t)}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                              🔒 {t.activo ? 'Desactivar' : 'Activar'}
                            </button>
                            <button onClick={() => handleDelete(t)}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50">🗑 Eliminar</button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <TablePagination total={total} page={page} perPage={perPage}
          onPage={setPage} onPerPage={(n) => { setPerPage(n); setPage(1); }} />
      </div>
    </div>
  );
}

/* ── Retention types & constants ─────────────────────────────────── */
interface Retencion {
  id: string;
  nombre: string;
  tipo: string;
  tipoDgii: string | null;
  porcentaje: number;
  cuentaContableVentas: string | null;
  cuentaContableCompras: string | null;
  cuentaContableAsumidas: string | null;
  descripcion: string | null;
  activo: boolean;
}

const RET_TIPO_LABELS: Record<string, string> = {
  RetencionITBIS: 'Retención ITBIS',
  RetencionISR: 'Retención de ISR',
  Otro: 'Otro tipo de retenciones',
};

const TIPO_DGII_OPTIONS = [
  'Alquileres',
  'Honorarios por servicios independiente',
  'Otras rentas (Ley 11-92, Art. 309 lit. modificado por Ley 30-26)',
  'Otras rentas (decreto 139-98, Art. 70 lit. a y b)',
  'Pagos a proveedores del estado (Ley 253-12)',
  'Juegos telefónicos (Norma 08-2011)',
  'Premios (Ley 253-12)',
  'Transferencia de título y propiedades',
  'Dividendos (Ley 253-12)',
  'Intereses a persona jurídicas o entidades no residentes (Ley 253-12)',
  'Intereses a persona jurídicas o entidades no residentes (Ley 57-2007)',
  'Intereses a personas físicas no residente (Ley 253-12)',
  'Intereses a personas físicas no residente (Leyes 57-2007 y 253-12)',
  'Intereses pagados por entidades no financieras a personas físicas residentes (Ley 253-12)',
  'Ganancia de capital (Norma 07-2011)',
  'Juegos vía internet (Ley 139-11, Art. 7)',
  'Otras retenciones (Norma 07-2007 modificado por ley 30-26)',
  'Interés pagados por entidades financieras a personas jurídicas, residentes (Norma 13-2011)',
  'Interés pagados por entidades financieras a personas jurídicas, residentes (Ley 253-12)',
  'Adquisición de bienes de personas físicas dedicadas al subsector de ganadería de carne bovina que son proveedores informales (Norma 04-25)',
  'Regalías o derechos pagados a no residente (Art. 305-2 introducido por la Ley 30-26)',
  'Remesas al exterior (Ley 253-12)',
  'Remesas al exterior (Mayores a 1,000 millones - Ley 30-26)',
];

function defaultRetentionAccounts(tipo: string) {
  if (tipo === 'RetencionITBIS') return { cuentaContableVentas: 'Retención de ITBIS a favor', cuentaContableCompras: 'Retención ITBIS por pagar', cuentaContableAsumidas: 'Retenciones asumidas' };
  if (tipo === 'RetencionISR')  return { cuentaContableVentas: 'Retención de ISR a favor',  cuentaContableCompras: 'Retención ISR por pagar',  cuentaContableAsumidas: '' };
  return { cuentaContableVentas: 'Otro tipo de retención a favor', cuentaContableCompras: '', cuentaContableAsumidas: '' };
}

const EMPTY_RET_FORM = {
  nombre: '', tipo: 'RetencionITBIS', tipoDgii: '', porcentaje: 30, descripcion: '',
  ...defaultRetentionAccounts('RetencionITBIS'),
};

/* ── Retention Modal ─────────────────────────────────────────────── */
function RetentionModal({ retention, onClose, onSave }: {
  retention: Retencion | null;
  onClose: () => void;
  onSave: (data: typeof EMPTY_RET_FORM) => Promise<void>;
}) {
  const [form, setForm] = useState(retention ? {
    nombre: retention.nombre, tipo: retention.tipo, tipoDgii: retention.tipoDgii ?? '',
    porcentaje: retention.porcentaje, descripcion: retention.descripcion ?? '',
    cuentaContableVentas: retention.cuentaContableVentas ?? '',
    cuentaContableCompras: retention.cuentaContableCompras ?? '',
    cuentaContableAsumidas: retention.cuentaContableAsumidas ?? '',
  } : { ...EMPTY_RET_FORM });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const f = (k: string, v: unknown) => setForm((s) => ({ ...s, [k]: v }));

  const changeTipo = (tipo: string) => {
    setForm((s) => ({ ...s, tipo, tipoDgii: '', ...defaultRetentionAccounts(tipo) }));
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try { await onSave(form); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error guardando'); }
    finally { setSaving(false); }
  };

  const isITBIS = form.tipo === 'RetencionITBIS';
  const isISR   = form.tipo === 'RetencionISR';
  const isOtro  = form.tipo === 'Otro';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 className="text-base font-bold text-slate-900">{retention ? 'Editar retención' : 'Nueva retención'}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">✕</button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5" style={{ maxHeight: '72vh' }}>
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Nombre *</label>
            <input value={form.nombre} onChange={(e) => f('nombre', e.target.value)} placeholder="Nombre de la retención"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Tipo *</label>
            <select value={form.tipo} onChange={(e) => changeTipo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
              {Object.entries(RET_TIPO_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>

          {isISR && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Tipo de retención ante la DGII *</label>
              <select value={form.tipoDgii} onChange={(e) => f('tipoDgii', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                <option value="">Seleccione un tipo de retención ante la DGII</option>
                {TIPO_DGII_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje *</label>
              <div className="relative">
                <input type="number" min="0" max="100" step="0.01" value={form.porcentaje}
                  onChange={(e) => f('porcentaje', Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-7 text-sm outline-none focus:border-indigo-500" />
                <span className="absolute right-3 top-2 text-sm text-slate-400">%</span>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Descripción</label>
            <textarea value={form.descripcion} onChange={(e) => f('descripcion', e.target.value)} rows={2}
              className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
          </div>

          {/* Advanced section */}
          <div className="rounded-lg border border-slate-200">
            <button type="button" onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <span>Opciones avanzadas</span>
              <span className={`transition-transform duration-150 ${showAdvanced ? 'rotate-180' : ''}`}>▾</span>
            </button>
            {showAdvanced && (
              <div className="space-y-4 border-t border-slate-100 px-4 py-4">
                {(isITBIS || isISR) && (
                  <>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable para ventas</label>
                      <select value={form.cuentaContableVentas} onChange={(e) => f('cuentaContableVentas', e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                        <option disabled value="Activos por retenciones a favor" className="text-slate-400">Activos por retenciones a favor</option>
                        <option disabled value="Retenciones a favor" className="text-slate-400">Retenciones a favor</option>
                        <option value="Retención de ITBIS a favor">Retención de ITBIS a favor</option>
                        <option value="Retención de ISR a favor">Retención de ISR a favor</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable para compras</label>
                      <select value={form.cuentaContableCompras} onChange={(e) => f('cuentaContableCompras', e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                        <option disabled value="Pasivos por retenciones corrientes" className="text-slate-400">Pasivos por retenciones corrientes</option>
                        <option disabled value="Retenciones por pagar" className="text-slate-400">Retenciones por pagar</option>
                        <option value="Retención ITBIS por pagar">Retención ITBIS por pagar</option>
                        <option value="Retención ISR por pagar">Retención ISR por pagar</option>
                      </select>
                    </div>
                    {isITBIS && (
                      <div>
                        <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable para retenciones asumidas</label>
                        <select value={form.cuentaContableAsumidas} onChange={(e) => f('cuentaContableAsumidas', e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500">
                          <option value="Retenciones asumidas">Retenciones asumidas</option>
                        </select>
                      </div>
                    )}
                  </>
                )}
                {isOtro && (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Cuenta contable para ventas</label>
                    <select value={form.cuentaContableVentas}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
                      <option value="Otro tipo de retención a favor">Otro tipo de retención a favor</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <button onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button onClick={submit} disabled={saving}
            className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Tab: Retenciones ────────────────────────────────────────────── */
function RetentionsTab({ tenantId }: { tenantId: string }) {
  const [retentions, setRetentions] = useState<Retencion[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<{ open: boolean; ret: Retencion | null }>({ open: false, ret: null });
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(30);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRetentions(await apiFetch<Retencion[]>('/tenant/retentions', tenantId)); }
    catch { /* silent */ }
    finally { setLoading(false); }
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const filtered = retentions.filter((r) =>
    r.nombre.toLowerCase().includes(search.toLowerCase()) ||
    RET_TIPO_LABELS[r.tipo]?.toLowerCase().includes(search.toLowerCase())
  );
  const total = filtered.length;
  const paged = filtered.slice((page - 1) * perPage, page * perPage);

  const handleSave = async (data: typeof EMPTY_RET_FORM) => {
    if (modal.ret) {
      const updated = await apiFetch<Retencion>(`/tenant/retentions/${modal.ret.id}`, tenantId, { method: 'PUT', body: JSON.stringify(data) });
      setRetentions((s) => s.map((r) => r.id === updated.id ? updated : r));
    } else {
      const created = await apiFetch<Retencion>('/tenant/retentions', tenantId, { method: 'POST', body: JSON.stringify(data) });
      setRetentions((s) => [...s, created]);
    }
  };

  const handleToggle = async (ret: Retencion) => {
    setMenuOpen(null);
    const updated = await apiFetch<Retencion>(`/tenant/retentions/${ret.id}/toggle`, tenantId, { method: 'PATCH' });
    setRetentions((s) => s.map((r) => r.id === updated.id ? updated : r));
  };

  const handleDelete = async (ret: Retencion) => {
    setMenuOpen(null);
    if (!confirm(`¿Eliminar "${ret.nombre}"?`)) return;
    await apiFetch(`/tenant/retentions/${ret.id}`, tenantId, { method: 'DELETE' });
    setRetentions((s) => s.filter((r) => r.id !== ret.id));
  };

  return (
    <div>
      {modal.open && (
        <RetentionModal retention={modal.ret} onClose={() => setModal({ open: false, ret: null })} onSave={handleSave} />
      )}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h4 className="text-base font-bold text-slate-900">Retenciones</h4>
          <button onClick={() => setModal({ open: true, ret: null })}
            className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500">
            + Nueva retención
          </button>
        </div>
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative">
            <span className="absolute left-3 top-2.5 text-slate-400">🔍</span>
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Buscar" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400" />
          </div>
        </div>
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">Cargando…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Nombre</th>
                  <th className="px-4 py-3">Porcentaje</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {paged.length === 0 ? (
                  <tr><td colSpan={6} className="py-10 text-center text-sm text-slate-400">Sin resultados</td></tr>
                ) : paged.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-800">{r.nombre}</td>
                    <td className="px-4 py-3 text-slate-700">{Number(r.porcentaje).toFixed(2)}%</td>
                    <td className="px-4 py-3 text-slate-600">{RET_TIPO_LABELS[r.tipo] ?? r.tipo}</td>
                    <td className="max-w-[200px] truncate px-4 py-3 text-slate-500">{r.descripcion ?? '—'}</td>
                    <td className="px-4 py-3">
                      {r.activo
                        ? <span className="inline-flex items-center justify-center rounded-full border-2 border-emerald-500 p-0.5 text-emerald-500">✓</span>
                        : <span className="text-xs text-slate-400">Inactivo</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="relative">
                        <button onClick={() => setMenuOpen(menuOpen === r.id ? null : r.id)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">⋮</button>
                        {menuOpen === r.id && (
                          <div className="absolute right-0 z-20 mt-1 w-36 rounded-xl border border-slate-100 bg-white py-1 shadow-xl">
                            <button onClick={() => { setMenuOpen(null); setModal({ open: true, ret: r }); }}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">✏ Editar</button>
                            <button onClick={() => handleToggle(r)}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                              🔒 {r.activo ? 'Desactivar' : 'Activar'}
                            </button>
                            <button onClick={() => handleDelete(r)}
                              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50">🗑 Eliminar</button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <TablePagination total={total} page={page} perPage={perPage}
          onPage={setPage} onPerPage={(n) => { setPerPage(n); setPage(1); }} />
      </div>
    </div>
  );
}

/* ── Fiscal mapping constants ────────────────────────────────────── */
const CAT_606 = [
  'Gastos de personal',
  'Gastos por trabajo, suministros y servicios',
  'Arrendamientos',
  'Gastos de activos fijos',
  'Gastos de representación',
  'Otras deducciones admitidas',
  'Gastos financieros',
  'Gastos extraordinarios',
  'Compras y gastos que hacen parte del costo de venta',
  'Adquisiciones de activos',
  'Gastos de seguro',
];

const CAT_607 = [
  'Ingresos por operaciones (No financieras)',
  'Ingresos financieros',
  'Ingresos extraordinarios',
  'Ingresos por arrendamientos',
  'Ingresos por ventas de activos depreciables',
  'Otros ingresos',
];

interface AccountMapping {
  id: string;
  code: string;
  name: string;
  type: string;
  mapping: { report606Cat: string | null; report606Type: string | null; report607Cat: string | null } | null;
}

/* ── Fiscal mapping table ────────────────────────────────────────── */
function FiscalMappingTable({ tenantId, report }: { tenantId: string; report: '606' | '607' }) {
  const [accounts, setAccounts] = useState<AccountMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const saving = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    setLoading(true);
    setSearch('');
    setPage(1);
    apiFetch<AccountMapping[]>(`/tenant/dgii-mappings?report=${report}`, tenantId)
      .then(setAccounts)
      .catch(() => {/* silent */})
      .finally(() => setLoading(false));
  }, [tenantId, report]);

  const updateMapping = useCallback((accountId: string, field: string, value: string | null) => {
    setAccounts((prev) => prev.map((a) =>
      a.id === accountId
        ? { ...a, mapping: { ...(a.mapping ?? { report606Cat: null, report606Type: null, report607Cat: null }), [field]: value || null } }
        : a
    ));
    if (saving.current[accountId]) clearTimeout(saving.current[accountId]);
    saving.current[accountId] = setTimeout(() => {
      const acc = accounts.find((a) => a.id === accountId);
      const m = acc?.mapping ?? {};
      apiFetch(`/tenant/dgii-mappings/${accountId}`, tenantId, {
        method: 'PUT',
        body: JSON.stringify({ ...m, [field]: value || null }),
      }).catch(() => {/* silent */});
    }, 400);
  }, [accounts, tenantId]);

  const filtered = accounts.filter((a) =>
    a.name.toLowerCase().includes(search.toLowerCase()) ||
    a.code.toLowerCase().includes(search.toLowerCase())
  );
  const paged = filtered.slice((page - 1) * perPage, page * perPage);

  if (loading) return <div className="py-10 text-center text-sm text-slate-400">Cargando cuentas…</div>;
  if (accounts.length === 0) return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 py-12 text-center">
      <p className="text-sm font-medium text-slate-500">No hay cuentas configuradas en el plan de cuentas.</p>
      <p className="mt-1 text-xs text-slate-400">Ve a Contabilidad → Plan de Cuentas para agregar cuentas.</p>
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3">
        <div className="relative">
          <span className="absolute left-3 top-2.5 text-slate-400">🔍</span>
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar cuenta" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-400" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-5 py-3">Cuenta contable</th>
              {report === '606' ? (
                <>
                  <th className="px-4 py-3 w-56">Categoría DGII</th>
                  <th className="px-4 py-3 w-32">Tipo de compra</th>
                </>
              ) : (
                <th className="px-4 py-3 w-72">Tipo de ingreso</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {paged.length === 0 ? (
              <tr><td colSpan={3} className="py-10 text-center text-sm text-slate-400">Sin resultados</td></tr>
            ) : paged.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50/60">
                <td className="px-5 py-2.5">
                  <span className="font-medium text-slate-800">{a.name}</span>
                  <span className="ml-2 text-xs text-slate-400">{a.code}</span>
                </td>
                {report === '606' ? (
                  <>
                    <td className="px-4 py-2">
                      <select value={a.mapping?.report606Cat ?? ''}
                        onChange={(e) => updateMapping(a.id, 'report606Cat', e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400">
                        <option value="">No Incluir</option>
                        {CAT_606.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <select value={a.mapping?.report606Type ?? ''}
                        onChange={(e) => updateMapping(a.id, 'report606Type', e.target.value)}
                        disabled={!a.mapping?.report606Cat}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400 disabled:opacity-40">
                        <option value="">—</option>
                        <option value="Bienes">Bienes</option>
                        <option value="Servicio">Servicio</option>
                      </select>
                    </td>
                  </>
                ) : (
                  <td className="px-4 py-2">
                    <select value={a.mapping?.report607Cat ?? ''}
                      onChange={(e) => updateMapping(a.id, 'report607Cat', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400">
                      <option value="">No Incluir</option>
                      {CAT_607.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination total={filtered.length} page={page} perPage={perPage}
        onPage={setPage} onPerPage={(n) => { setPerPage(n); setPage(1); }} />
    </div>
  );
}

/* ── Tab: Reportes Fiscales ──────────────────────────────────────── */
function ReportsTab({ cfg, patch, saving, tenantId }: { cfg: FiscalConfig; patch: (d: Partial<FiscalConfig>) => void; saving: boolean; tenantId: string }) {
  const [activeReport, setActiveReport] = useState<'606' | '607'>('606');

  return (
    <div className="space-y-5">
      {/* Fiscal mapping section */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-bold text-slate-900">Configuración de reportes fiscales</h4>
            <p className="mt-0.5 text-xs text-slate-500">Selecciona un reporte y configura sus categorías DGII.</p>
          </div>
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(['606', '607'] as const).map((r) => (
              <button key={r} onClick={() => setActiveReport(r)}
                className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-semibold transition-all ${activeReport === r ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                <span className="text-xs">📄</span> Reporte {r}
              </button>
            ))}
          </div>
        </div>
        <FiscalMappingTable tenantId={tenantId} report={activeReport} />
      </div>

      <SectionCard title="Preferencias de exportación" description="Formato predeterminado al descargar declaraciones.">
        <div className="flex gap-2">
          {(['txt', 'xlsx'] as const).map((fmt) => (
            <button key={fmt} disabled={saving} onClick={() => patch({ defaultExportFormat: fmt })}
              className={`flex-1 rounded-lg border py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${cfg.defaultExportFormat === fmt ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}>
              {fmt === 'txt' ? '.TXT  (DGII oficial)' : '.XLSX (Excel legible)'}
            </button>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Alertas de período">
        <FieldRow label="Alerta de cierre mensual" hint="Muestra un aviso N días antes del fin del período fiscal.">
          <Toggle disabled={saving} checked={cfg.fiscalCloseAlertDays !== null}
            onChange={(v) => patch({ fiscalCloseAlertDays: v ? 5 : null })} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${cfg.fiscalCloseAlertDays !== null ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Días de anticipación</label>
          <div className="flex items-center gap-2">
            <input type="number" min="1" max="30" disabled={saving} value={cfg.fiscalCloseAlertDays ?? 5}
              onChange={(e) => patch({ fiscalCloseAlertDays: Number(e.target.value) })}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50" />
            <span className="text-sm text-slate-500">días antes del cierre</span>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

/* ── Tab: Configuración Avanzada ─────────────────────────────────── */
const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

function AdvancedTab({ cfg, patch, saving }: { cfg: FiscalConfig; patch: (d: Partial<FiscalConfig>) => void; saving: boolean }) {
  return (
    <div className="space-y-5">
      <SectionCard title="Secuencias NCF" description="Parámetros para la gestión de Números de Comprobante Fiscal.">
        <FieldRow label="Alerta de secuencias bajas" hint="Avisa cuando quedan menos de N comprobantes disponibles en una secuencia.">
          <div className="flex items-center gap-2">
            <input type="number" min="1" disabled={saving} value={cfg.ncfWarningThreshold}
              onChange={(e) => patch({ ncfWarningThreshold: Number(e.target.value) })}
              className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50" />
            <span className="text-sm text-slate-500">NCF restantes</span>
          </div>
        </FieldRow>
        <FieldRow label="Validar NCF estrictamente" hint="Bloquea ventas si no hay NCF disponibles del tipo requerido. Recomendado para empresas fiscales.">
          <Toggle disabled={saving} checked={cfg.strictNcfValidation} onChange={(v) => patch({ strictNcfValidation: v })} />
        </FieldRow>
      </SectionCard>

      <SectionCard title="Año fiscal" description="Período contable que usa el sistema para los estados financieros y cierres.">
        <label className="mb-1 block text-sm font-medium text-slate-700">Mes de inicio del año fiscal</label>
        <select disabled={saving} value={cfg.fiscalYearStartMonth}
          onChange={(e) => patch({ fiscalYearStartMonth: Number(e.target.value) })}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50">
          {MONTHS.map((m, i) => <option key={i + 1} value={i + 1}>{m}</option>)}
        </select>
        <p className="mt-1 text-xs text-slate-400">Por defecto: Enero (año fiscal = año calendario).</p>
      </SectionCard>

      <SectionCard title="Comportamiento de comprobantes" description="Reglas para anulación y manejo de facturas.">
        <FieldRow label="Anular automáticamente en devoluciones" hint="Al procesar una devolución, genera el 608 automáticamente.">
          <Toggle disabled={saving} checked={cfg.autoVoidOnReturn} onChange={(v) => patch({ autoVoidOnReturn: v })} />
        </FieldRow>
      </SectionCard>
    </div>
  );
}

/* ── Main component ──────────────────────────────────────────────── */
export function TaxesPanel({ tenantId }: { tenantId: string }) {
  const [active, setActive] = useState<TaxTab>('taxes');
  const [cfg, setCfg] = useState<FiscalConfig>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<FiscalConfig>('/tenant/fiscal-config', tenantId);
      setCfg(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando configuración fiscal');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const patch = (delta: Partial<FiscalConfig>) => setCfg((s) => ({ ...s, ...delta }));

  const save = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const data = await apiFetch<FiscalConfig>('/tenant/fiscal-config', tenantId, {
        method: 'PUT',
        body: JSON.stringify(cfg),
      });
      setCfg(data);
      setSuccess('Configuración guardada correctamente.');
      setTimeout(() => setSuccess(''), 4000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando configuración');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Feedback banners */}
      {error   && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {success && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</div>}

      {/* Segmented nav — scrollable on mobile */}
      <div className="overflow-x-auto">
        <div className="flex min-w-max gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((t) => (
            <button key={t.key} onClick={() => setActive(t.key)}
              className={`flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${active === t.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Panel content */}
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">Cargando configuración…</div>
      ) : (
        <div>
          {active === 'taxes'      && <TaxesTab      tenantId={tenantId} />}
          {active === 'retentions' && <RetentionsTab tenantId={tenantId} />}
          {active === 'reports'    && <ReportsTab    cfg={cfg} patch={patch} saving={saving} tenantId={tenantId} />}
          {active === 'advanced'   && <AdvancedTab   cfg={cfg} patch={patch} saving={saving} />}
        </div>
      )}

      {/* Save button — only for config tabs, not taxes (has its own CRUD) */}
      {!loading && active !== 'taxes' && active !== 'retentions' && (
        <div className="flex justify-end border-t border-slate-100 pt-4">
          <button onClick={save} disabled={saving}
            className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar configuración DGII'}
          </button>
        </div>
      )}
    </div>
  );
}
