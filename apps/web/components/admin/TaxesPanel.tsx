'use client';

import { useCallback, useEffect, useState } from 'react';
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

/* ── Tab: Impuestos ──────────────────────────────────────────────── */
const TAX_TYPES = [
  { code: 'ITBIS_18', label: 'ITBIS 18%', rate: '18%', color: 'indigo' as const },
  { code: 'ITBIS_16', label: 'ITBIS 16%', rate: '16%', color: 'amber'  as const },
  { code: 'EXENTO',   label: 'Exento',    rate: '0%',  color: 'emerald' as const },
  { code: 'TASA_0',   label: 'Tasa 0%',   rate: '0%',  color: 'slate'   as const },
];

function TaxesTab({ cfg, patch, saving }: { cfg: FiscalConfig; patch: (d: Partial<FiscalConfig>) => void; saving: boolean }) {
  const toggleCode = (code: string) => {
    const next = cfg.enabledTaxCodes.includes(code)
      ? cfg.enabledTaxCodes.filter((c) => c !== code)
      : [...cfg.enabledTaxCodes, code];
    patch({ enabledTaxCodes: next });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="Tipos de impuesto activos" description="Define qué tipos de ITBIS están disponibles al crear productos y facturas.">
        <div className="divide-y divide-slate-100">
          {TAX_TYPES.map((t) => (
            <FieldRow key={t.code} label={t.label} hint={`Tasa: ${t.rate} · Código DGII: ${t.code}`}>
              <div className="flex items-center gap-3">
                <Badge label={t.rate} color={t.color} />
                <Toggle disabled={saving} checked={cfg.enabledTaxCodes.includes(t.code)} onChange={() => toggleCode(t.code)} />
              </div>
            </FieldRow>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Impuesto predeterminado en ventas" description="Tasa que se aplica automáticamente a nuevos productos.">
        <select
          disabled={saving}
          value={String(cfg.defaultTaxPercentage)}
          onChange={(e) => patch({ defaultTaxPercentage: Number(e.target.value) })}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50"
        >
          {TAX_TYPES.map((t) => (
            <option key={t.code} value={t.code === 'ITBIS_18' ? '18' : t.code === 'ITBIS_16' ? '16' : '0'}>{t.label} ({t.rate})</option>
          ))}
        </select>
      </SectionCard>
    </div>
  );
}

/* ── Tab: Retenciones ────────────────────────────────────────────── */
function RetentionsTab({ cfg, patch, saving }: { cfg: FiscalConfig; patch: (d: Partial<FiscalConfig>) => void; saving: boolean }) {
  return (
    <div className="space-y-5">
      <SectionCard title="Retención ISR (Impuesto sobre la Renta)" description="Se aplica a compras a proveedores según el Código Tributario dominicano.">
        <FieldRow label="Aplicar retención ISR en compras" hint="Genera el Formato 623 / IR-17 en Contabilidad. Las nuevas compras calcularán la retención automáticamente.">
          <Toggle disabled={saving} checked={cfg.applyIsrRetention} onChange={(v) => patch({ applyIsrRetention: v })} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${cfg.applyIsrRetention ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje de retención ISR</label>
          <div className="flex items-center gap-2">
            <input type="number" min="0" max="100" disabled={saving} value={cfg.isrRetentionPct}
              onChange={(e) => patch({ isrRetentionPct: Number(e.target.value) })}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50" />
            <span className="text-sm text-slate-500">%</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">Valor estándar: 10 % para personas jurídicas.</p>
        </div>
      </SectionCard>

      <SectionCard title="Retención ITBIS" description="Aplica cuando tu empresa está designada como agente de retención de ITBIS.">
        <FieldRow label="Aplicar retención ITBIS en compras" hint="Las nuevas compras calcularán la retención automáticamente sobre el ITBIS de la factura.">
          <Toggle disabled={saving} checked={cfg.applyItbisRetention} onChange={(v) => patch({ applyItbisRetention: v })} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${cfg.applyItbisRetention ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje de retención ITBIS</label>
          <div className="flex items-center gap-2">
            <input type="number" min="0" max="100" disabled={saving} value={cfg.itbisRetentionPct}
              onChange={(e) => patch({ itbisRetentionPct: Number(e.target.value) })}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:opacity-50" />
            <span className="text-sm text-slate-500">%</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">Valor estándar: 30 % del ITBIS de la factura.</p>
        </div>
      </SectionCard>
    </div>
  );
}

/* ── Tab: Reportes Fiscales ──────────────────────────────────────── */
const DGII_FORMATS = [
  { code: '606', label: '606 — Compras y gastos' },
  { code: '607', label: '607 — Ventas a crédito' },
  { code: '608', label: '608 — Comprobantes anulados' },
  { code: 'IT1', label: 'IT-1 — Declaración mensual ITBIS' },
  { code: '623', label: '623 — Retenciones (IR-17)' },
];

function ReportsTab({ cfg, patch, saving }: { cfg: FiscalConfig; patch: (d: Partial<FiscalConfig>) => void; saving: boolean }) {
  const toggleFormat = (code: string) => {
    const next = cfg.enabledDgiiFormats.includes(code)
      ? cfg.enabledDgiiFormats.filter((f) => f !== code)
      : [...cfg.enabledDgiiFormats, code];
    patch({ enabledDgiiFormats: next });
  };

  return (
    <div className="space-y-5">
      <SectionCard title="Formatos DGII habilitados" description="Elige qué declaraciones aparecen en la sección de Contabilidad.">
        <div className="divide-y divide-slate-100">
          {DGII_FORMATS.map((f) => (
            <FieldRow key={f.code} label={f.label}>
              <Toggle disabled={saving} checked={cfg.enabledDgiiFormats.includes(f.code)} onChange={() => toggleFormat(f.code)} />
            </FieldRow>
          ))}
        </div>
      </SectionCard>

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
          {active === 'taxes'      && <TaxesTab      cfg={cfg} patch={patch} saving={saving} />}
          {active === 'retentions' && <RetentionsTab cfg={cfg} patch={patch} saving={saving} />}
          {active === 'reports'    && <ReportsTab    cfg={cfg} patch={patch} saving={saving} />}
          {active === 'advanced'   && <AdvancedTab   cfg={cfg} patch={patch} saving={saving} />}
        </div>
      )}

      {/* Save button — always visible at bottom */}
      {!loading && (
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
