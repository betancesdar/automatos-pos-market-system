'use client';

import { useState } from 'react';

type TaxTab = 'taxes' | 'retentions' | 'reports' | 'advanced';

const tabs: { key: TaxTab; label: string }[] = [
  { key: 'taxes',      label: 'Impuestos' },
  { key: 'retentions', label: 'Retenciones' },
  { key: 'reports',    label: 'Reportes Fiscales' },
  { key: 'advanced',   label: 'Configuración Avanzada' },
];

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
    <div className="flex items-start justify-between gap-6 py-3 first:pt-0 last:pb-0 border-b border-slate-100 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${checked ? 'bg-indigo-600' : 'bg-slate-200'}`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`}
      />
    </button>
  );
}

function Badge({ label, color }: { label: string; color: 'indigo' | 'emerald' | 'amber' | 'slate' }) {
  const cls = {
    indigo: 'bg-indigo-50 text-indigo-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber:   'bg-amber-50 text-amber-700',
    slate:   'bg-slate-100 text-slate-600',
  }[color];
  return <span className={`rounded px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>;
}

/* ── Tab: Impuestos ──────────────────────────────────────────────── */
const TAX_TYPES = [
  { code: 'ITBIS_18', label: 'ITBIS 18%',  rate: '18%',  color: 'indigo' as const, defaultOn: true },
  { code: 'ITBIS_16', label: 'ITBIS 16%',  rate: '16%',  color: 'amber'  as const, defaultOn: false },
  { code: 'EXENTO',   label: 'Exento',      rate: '0%',   color: 'emerald'as const, defaultOn: true },
  { code: 'TASA_0',   label: 'Tasa 0%',     rate: '0%',   color: 'slate'  as const, defaultOn: false },
];

function TaxesTab() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>(
    Object.fromEntries(TAX_TYPES.map((t) => [t.code, t.defaultOn]))
  );

  return (
    <div className="space-y-5">
      <SectionCard
        title="Tipos de impuesto activos"
        description="Define qué tipos de ITBIS están disponibles al crear productos y facturas."
      >
        <div className="divide-y divide-slate-100">
          {TAX_TYPES.map((t) => (
            <FieldRow key={t.code} label={t.label} hint={`Tasa: ${t.rate} · Código DGII: ${t.code}`}>
              <div className="flex items-center gap-3">
                <Badge label={t.rate} color={t.color} />
                <Toggle checked={enabled[t.code] ?? false} onChange={(v) => setEnabled((s) => ({ ...s, [t.code]: v }))} />
              </div>
            </FieldRow>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Impuesto predeterminado en ventas"
        description="Tasa que se aplica automáticamente a nuevos productos."
      >
        <select
          defaultValue="ITBIS_18"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
        >
          {TAX_TYPES.map((t) => (
            <option key={t.code} value={t.code}>{t.label} ({t.rate})</option>
          ))}
        </select>
      </SectionCard>
    </div>
  );
}

/* ── Tab: Retenciones ────────────────────────────────────────────── */
function RetentionsTab() {
  const [applyIsr,   setApplyIsr]   = useState(true);
  const [applyItbis, setApplyItbis] = useState(false);
  const [isrPct,     setIsrPct]     = useState('10');
  const [itbisPct,   setItbisPct]   = useState('30');

  return (
    <div className="space-y-5">
      <SectionCard
        title="Retención ISR (Impuesto sobre la Renta)"
        description="Se aplica a compras a proveedores según el Código Tributario dominicano."
      >
        <FieldRow label="Aplicar retención ISR en compras" hint="Genera el Formato 623 / IR-17 en Contabilidad.">
          <Toggle checked={applyIsr} onChange={setApplyIsr} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${applyIsr ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje de retención ISR</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              max="100"
              value={isrPct}
              onChange={(e) => setIsrPct(e.target.value)}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <span className="text-sm text-slate-500">%</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">Valor estándar: 10 % para personas jurídicas.</p>
        </div>
      </SectionCard>

      <SectionCard
        title="Retención ITBIS"
        description="Aplica cuando tu empresa está designada como agente de retención de ITBIS."
      >
        <FieldRow label="Aplicar retención ITBIS en compras" hint="Genera el Formato 606 con la columna ITBIS retenido.">
          <Toggle checked={applyItbis} onChange={setApplyItbis} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${applyItbis ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Porcentaje de retención ITBIS</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              max="100"
              value={itbisPct}
              onChange={(e) => setItbisPct(e.target.value)}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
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

function ReportsTab() {
  const [autoClose, setAutoClose]   = useState(false);
  const [alertDays, setAlertDays]   = useState('5');
  const [defFormat, setDefFormat]   = useState<'txt' | 'xlsx'>('txt');
  const [enabled, setEnabled] = useState<Record<string, boolean>>(
    Object.fromEntries(DGII_FORMATS.map((f) => [f.code, true]))
  );

  return (
    <div className="space-y-5">
      <SectionCard
        title="Formatos DGII habilitados"
        description="Elige qué declaraciones aparecen en la sección de Contabilidad."
      >
        <div className="divide-y divide-slate-100">
          {DGII_FORMATS.map((f) => (
            <FieldRow key={f.code} label={f.label}>
              <Toggle checked={enabled[f.code] ?? false} onChange={(v) => setEnabled((s) => ({ ...s, [f.code]: v }))} />
            </FieldRow>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="Preferencias de exportación"
        description="Formato predeterminado al descargar declaraciones."
      >
        <div className="flex gap-2">
          {(['txt', 'xlsx'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => setDefFormat(fmt)}
              className={`flex-1 rounded-lg border py-2.5 text-sm font-semibold transition-colors ${
                defFormat === fmt
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              {fmt === 'txt' ? '.TXT  (DGII oficial)' : '.XLSX (Excel legible)'}
            </button>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Alertas de período">
        <FieldRow
          label="Alerta de cierre mensual"
          hint="Muestra un aviso N días antes del fin del período fiscal."
        >
          <Toggle checked={autoClose} onChange={setAutoClose} />
        </FieldRow>
        <div className={`mt-4 transition-opacity duration-200 ${autoClose ? 'opacity-100' : 'pointer-events-none opacity-40'}`}>
          <label className="mb-1 block text-sm font-medium text-slate-700">Días de anticipación</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="1"
              max="30"
              value={alertDays}
              onChange={(e) => setAlertDays(e.target.value)}
              className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <span className="text-sm text-slate-500">días antes del cierre</span>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

/* ── Tab: Configuración Avanzada ─────────────────────────────────── */
function AdvancedTab() {
  const [ncfWarning, setNcfWarning] = useState('50');
  const [fiscalMonth, setFiscalMonth] = useState('1');
  const [strictNcf, setStrictNcf] = useState(true);
  const [autoVoid, setAutoVoid] = useState(false);

  return (
    <div className="space-y-5">
      <SectionCard
        title="Secuencias NCF"
        description="Parámetros para la gestión de Números de Comprobante Fiscal."
      >
        <FieldRow
          label="Alerta de secuencias bajas"
          hint="Avisa cuando quedan menos de N comprobantes disponibles."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="1"
              value={ncfWarning}
              onChange={(e) => setNcfWarning(e.target.value)}
              className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <span className="text-sm text-slate-500">NCF restantes</span>
          </div>
        </FieldRow>
        <FieldRow label="Validar NCF estrictamente" hint="Bloquea ventas si no hay NCF disponibles del tipo correcto.">
          <Toggle checked={strictNcf} onChange={setStrictNcf} />
        </FieldRow>
      </SectionCard>

      <SectionCard
        title="Año fiscal"
        description="Período contable que usa el sistema para los estados financieros."
      >
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Mes de inicio del año fiscal</label>
          <select
            value={fiscalMonth}
            onChange={(e) => setFiscalMonth(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          >
            {['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']
              .map((m, i) => <option key={i + 1} value={String(i + 1)}>{m}</option>)}
          </select>
          <p className="mt-1 text-xs text-slate-400">Por defecto: Enero (año fiscal = año calendario).</p>
        </div>
      </SectionCard>

      <SectionCard
        title="Comportamiento de comprobantes"
        description="Reglas para anulación y manejo de facturas."
      >
        <FieldRow
          label="Anular automáticamente en devoluciones"
          hint="Al procesar una devolución, genera el 608 automáticamente."
        >
          <Toggle checked={autoVoid} onChange={setAutoVoid} />
        </FieldRow>
      </SectionCard>
    </div>
  );
}

/* ── Main component ──────────────────────────────────────────────── */
export function TaxesPanel({ tenantId: _tenantId }: { tenantId: string }) {
  const [active, setActive] = useState<TaxTab>('taxes');

  return (
    <div className="space-y-5">
      {/* Segmented nav — scrollable on mobile */}
      <div className="overflow-x-auto">
        <div className="flex min-w-max gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setActive(t.key)}
              className={`flex-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                active === t.key
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Panel content */}
      <div>
        {active === 'taxes'      && <TaxesTab />}
        {active === 'retentions' && <RetentionsTab />}
        {active === 'reports'    && <ReportsTab />}
        {active === 'advanced'   && <AdvancedTab />}
      </div>
    </div>
  );
}
