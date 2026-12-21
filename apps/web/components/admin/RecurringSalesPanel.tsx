'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

interface Customer { id: string; name: string; docNumber?: string | null }
interface Product { id: string; name: string; price: number }

interface Line {
  productId: string; description: string;
  quantity: string; price: string; discountPct: string; taxRate: string;
}

interface SavedLine {
  id: string; productId?: string | null; description: string;
  quantity: string; price: string; discountPct: string; taxRate: string; subtotal: string;
  product?: { id: string; name: string; price: number } | null;
}

interface SavedRS {
  id: string; number: number; status: string; ncfType: string; generateAs: string;
  startDate: string; endDate?: string | null; frequency: number;
  paymentTermDays?: number | null; notes?: string | null; terms?: string | null;
  observations?: string | null; customerId?: string | null; customerName?: string | null;
  subtotal: string; discount: string; tax: string; total: string;
  customer?: { id: string; name: string; docNumber?: string | null } | null;
  lines: SavedLine[];
}

const NCF_TYPES = [
  { value: 'CONSUMIDOR_FINAL', label: 'Consumidor Final (02)' },
  { value: 'CREDITO_FISCAL', label: 'Crédito Fiscal (01)' },
  { value: 'GUBERNAMENTAL', label: 'Gubernamental' },
  { value: 'REGISTRO_UNICO_INGRESO', label: 'Régimen Único de Ingresos' },
];

const GENERATE_AS = [
  { value: 'DRAFT', label: 'Borrador' },
  { value: 'PENDING_APPROVAL', label: 'Por aprobación' },
  { value: 'RECEIVABLE', label: 'Por cobrar' },
];

const PAYMENT_TERMS = [
  { value: 0, label: 'Al recibir' },
  { value: 15, label: '15 días' },
  { value: 30, label: '30 días' },
  { value: 45, label: '45 días' },
  { value: 60, label: '60 días' },
  { value: 90, label: '90 días' },
];

const fmt = (n: string | number) =>
  'RD$ ' + Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const statusTone = (s: string): 'emerald' | 'amber' | 'slate' =>
  s === 'ACTIVE' ? 'emerald' : s === 'PAUSED' ? 'amber' : 'slate';

const statusLabel = (s: string) =>
  s === 'ACTIVE' ? 'Activa' : s === 'PAUSED' ? 'Pausada' : 'Finalizada';

const generateAsLabel = (g: string) =>
  GENERATE_AS.find((x) => x.value === g)?.label ?? g;

const today = () => new Date().toISOString().slice(0, 10);

const emptyLine = (): Line => ({
  productId: '', description: '', quantity: '1', price: '0', discountPct: '0', taxRate: '18',
});

type View = 'list' | 'new' | 'detail';

export function RecurringSalesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [records, setRecords] = useState<SavedRS[]>([]);
  const [selected, setSelected] = useState<SavedRS | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [startDate, setStartDate] = useState(today());
  const [vigencia, setVigencia] = useState<'indefinido' | 'fecha'>('indefinido');
  const [endDate, setEndDate] = useState('');
  const [frequency, setFrequency] = useState(1);
  const [ncfType, setNcfType] = useState('CONSUMIDOR_FINAL');
  const [generateAs, setGenerateAs] = useState('DRAFT');
  const [paymentTermDays, setPaymentTermDays] = useState(0);
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [observations, setObservations] = useState('');
  const [nextNumber, setNextNumber] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await apiFetch<SavedRS[]>('recurring-sales', tenantId);
    setRecords(data ?? []);
    setLoading(false);
  }, [tenantId]);

  useEffect(() => { load(); }, [load]);

  const openNew = async () => {
    const [cust, prod, num] = await Promise.all([
      apiFetch<Customer[]>('customers', tenantId),
      apiFetch<Product[]>('catalog/products', tenantId),
      apiFetch<{ number: number }>('recurring-sales/next-number', tenantId),
    ]);
    setCustomers(cust ?? []);
    setProducts(prod ?? []);
    setNextNumber(num?.number ?? 1);
    setStartDate(today());
    setVigencia('indefinido');
    setEndDate('');
    setFrequency(1);
    setNcfType('CONSUMIDOR_FINAL');
    setGenerateAs('DRAFT');
    setPaymentTermDays(0);
    setCustomerId('');
    setLines([emptyLine()]);
    setNotes('');
    setTerms('');
    setObservations('');
    setView('new');
  };

  const openDetail = async (rs: SavedRS) => {
    const full = await apiFetch<SavedRS>(`recurring-sales/${rs.id}`, tenantId);
    setSelected(full ?? rs);
    setView('detail');
  };

  const lineSubtotal = (l: Line) => {
    const qty = parseFloat(l.quantity) || 0;
    const price = parseFloat(l.price) || 0;
    const disc = parseFloat(l.discountPct) || 0;
    const tax = parseFloat(l.taxRate) || 0;
    const gross = qty * price;
    const taxable = gross * (1 - disc / 100);
    return taxable * (1 + tax / 100);
  };

  const totals = () => {
    let sub = 0, disc = 0, tax = 0;
    lines.forEach((l) => {
      const qty = parseFloat(l.quantity) || 0;
      const price = parseFloat(l.price) || 0;
      const dp = parseFloat(l.discountPct) || 0;
      const tr = parseFloat(l.taxRate) || 0;
      const gross = qty * price;
      const da = gross * dp / 100;
      const taxable = gross - da;
      sub += taxable;
      disc += da;
      tax += taxable * tr / 100;
    });
    return { sub, disc, tax, total: sub + tax };
  };

  const save = async () => {
    setSaving(true);
    const selectedCustomer = customers.find((c) => c.id === customerId);
    const payload = {
      customerId: customerId || null,
      customerName: selectedCustomer?.name ?? null,
      ncfType,
      generateAs,
      paymentTermDays,
      startDate,
      endDate: vigencia === 'fecha' ? endDate || null : null,
      frequency,
      notes: notes || null,
      terms: terms || null,
      observations: observations || null,
      lines: lines.map((l) => ({
        productId: l.productId || null,
        description: l.description || products.find((p) => p.id === l.productId)?.name || 'Servicio',
        quantity: parseFloat(l.quantity) || 1,
        price: parseFloat(l.price) || 0,
        discountPct: parseFloat(l.discountPct) || 0,
        taxRate: parseFloat(l.taxRate) || 0,
      })),
    };
    await apiFetch('recurring-sales', tenantId, { method: 'POST', body: JSON.stringify(payload) });
    setSaving(false);
    await load();
    setView('list');
  };

  const changeStatus = async (id: string, status: string) => {
    await apiFetch(`recurring-sales/${id}/status`, tenantId, {
      method: 'PATCH', body: JSON.stringify({ status }),
    });
    await load();
    if (selected?.id === id) {
      const updated = await apiFetch<SavedRS>(`recurring-sales/${id}`, tenantId);
      setSelected(updated ?? null);
    }
  };

  const setLineField = (i: number, field: keyof Line, val: string) => {
    setLines((prev) => prev.map((l, idx) => idx === i ? { ...l, [field]: val } : l));
  };

  const selectProduct = (i: number, productId: string) => {
    const p = products.find((x) => x.id === productId);
    setLines((prev) => prev.map((l, idx) =>
      idx === i ? { ...l, productId, description: p?.name ?? '', price: String(p?.price ?? 0) } : l,
    ));
  };

  const startDay = startDate ? new Date(startDate + 'T12:00:00').getDate() : '?';
  const t = totals();

  const active = records.filter((r) => r.status === 'ACTIVE').length;
  const paused = records.filter((r) => r.status === 'PAUSED').length;
  const ended = records.filter((r) => r.status === 'ENDED').length;

  // ─── List ───────────────────────────────────────────────────────────────────
  if (view === 'list') return (
    <div className="space-y-6">
      <SectionHeader title="Ventas recurrentes" description="Facturas automáticas periódicas a clientes"
        actions={<Button onClick={openNew}>+ Nueva factura recurrente</Button>} />

      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Activas', value: active, tone: 'emerald' },
          { label: 'Pausadas', value: paused, tone: 'amber' },
          { label: 'Finalizadas', value: ended, tone: 'slate' },
        ].map(({ label, value, tone }) => (
          <SoftCard key={label} className="text-center py-4">
            <div className="text-2xl font-bold text-slate-800">{value}</div>
            <div className="text-sm text-slate-500 mt-1">{label}</div>
          </SoftCard>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-12 text-slate-400">Cargando...</div>
      ) : records.length === 0 ? (
        <EmptyState title="Sin facturas recurrentes" hint="Crea tu primera factura recurrente para comenzar." />
      ) : (
        <SoftCard>
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>No.</th>
                <th className={thClass}>Cliente</th>
                <th className={thClass}>NCF</th>
                <th className={thClass}>Generar como</th>
                <th className={thClass}>Frecuencia</th>
                <th className={thClass}>Estado</th>
                <th className={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} className={trClass} onClick={() => openDetail(r)}>
                  <td className={tdClass}>RS-{String(r.number).padStart(6, '0')}</td>
                  <td className={tdClass}>{r.customer?.name ?? r.customerName ?? '—'}</td>
                  <td className={tdClass}>{NCF_TYPES.find((x) => x.value === r.ncfType)?.label ?? r.ncfType}</td>
                  <td className={tdClass}>{generateAsLabel(r.generateAs)}</td>
                  <td className={tdClass}>Cada {r.frequency} {r.frequency === 1 ? 'mes' : 'meses'}</td>
                  <td className={tdClass}>
                    <Pill tone={statusTone(r.status)}>{statusLabel(r.status)}</Pill>
                  </td>
                  <td className={tdNum}>{fmt(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </SoftCard>
      )}
    </div>
  );

  // ─── New ────────────────────────────────────────────────────────────────────
  if (view === 'new') return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-800">Nueva factura recurrente</h1>
        <button className="text-sm px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50">
          Más ajustes
        </button>
      </div>

      {/* Recurrencia */}
      <SoftCard>
        <h2 className="font-medium text-slate-700 mb-4">Recurrencia</h2>
        <div className="grid grid-cols-2 gap-6">
          <div>
            <Field label="Fecha de inicio *">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                className={inputClass} />
            </Field>
            <p className="text-xs text-slate-400 mt-1">Se facturará el día {startDay} de cada mes</p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-600 mb-2">Frecuencia *</label>
              <div className="flex items-center gap-2">
                <button onClick={() => setFrequency((f) => Math.max(1, f - 1))}
                  className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-50 text-slate-600">−</button>
                <span className="w-10 text-center font-medium">{frequency}</span>
                <button onClick={() => setFrequency((f) => f + 1)}
                  className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-50 text-slate-600">+</button>
              </div>
              <p className="text-xs text-slate-400 mt-1">Meses</p>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-2">Vigencia hasta</label>
            <label className="flex items-center gap-2 cursor-pointer mb-2">
              <input type="radio" checked={vigencia === 'indefinido'} onChange={() => setVigencia('indefinido')}
                className="accent-indigo-600" />
              <span className="text-sm text-slate-700">Indefinido</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" checked={vigencia === 'fecha'} onChange={() => setVigencia('fecha')}
                className="accent-indigo-600" />
              <span className="text-sm text-slate-700">El día</span>
            </label>
            {vigencia === 'fecha' && (
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)}
                className={`${inputClass} mt-2`} />
            )}
          </div>
        </div>
      </SoftCard>

      {/* Document block */}
      <SoftCard>
        <div className="flex items-start justify-between gap-4">
          <div className="border-2 border-dashed border-slate-200 rounded-lg p-4 text-center w-44 shrink-0">
            <p className="text-xs font-medium text-slate-500">Sube tu logo</p>
            <p className="text-[10px] text-slate-400 mt-1">Elige un archivo. Tamaño sugerido 178px por 51px</p>
          </div>
          <div className="flex-1 text-center font-semibold text-slate-700 self-center">
            {'Mi empresa'}
          </div>
          <div className="text-right space-y-1 shrink-0">
            <select value={ncfType} onChange={(e) => setNcfType(e.target.value)} className={inputClass}>
              {NCF_TYPES.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
            </select>
            <p className="text-sm text-slate-500">No. RS-{String(nextNumber).padStart(6, '0')}</p>
          </div>
        </div>
      </SoftCard>

      {/* Ajustes */}
      <SoftCard>
        <h2 className="font-medium text-slate-700 mb-4">Ajustes</h2>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Generar como *">
            <select value={generateAs} onChange={(e) => setGenerateAs(e.target.value)} className={inputClass}>
              {GENERATE_AS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </Field>
          <Field label="Plazo de pago *">
            <select value={paymentTermDays} onChange={(e) => setPaymentTermDays(Number(e.target.value))} className={inputClass}>
              {PAYMENT_TERMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>
        </div>
      </SoftCard>

      {/* Cliente */}
      <SoftCard>
        <h2 className="font-medium text-slate-700 mb-4">Información de la factura recurrente</h2>
        <Field label="Cliente *">
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputClass}>
            <option value="">Seleccionar</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.docNumber ? ` — ${c.docNumber}` : ''}</option>
            ))}
          </select>
        </Field>
      </SoftCard>

      {/* Productos y servicios */}
      <SoftCard>
        <h2 className="font-medium text-slate-700 mb-4">Productos y servicios</h2>
        <TableShell>
          <thead className={theadClass}>
            <tr>
              <th className={thClass} style={{ width: '30%' }}>Producto o servicios</th>
              <th className={thNum} style={{ width: '8%' }}>Cantidad</th>
              <th className={thNum} style={{ width: '12%' }}>Precio</th>
              <th className={thNum} style={{ width: '10%' }}>Descuento %</th>
              <th className={thNum} style={{ width: '10%' }}>Impuesto %</th>
              <th className={thNum} style={{ width: '12%' }}>Subtotal</th>
              <th className={thClass} style={{ width: '4%' }}></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className="p-2">
                  <select value={l.productId} onChange={(e) => selectProduct(i, e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded px-2 py-1">
                    <option value="">Seleccionar</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  {l.productId && (
                    <input type="text" value={l.description} onChange={(e) => setLineField(i, 'description', e.target.value)}
                      placeholder="Descripción" className="w-full mt-1 text-xs border border-slate-200 rounded px-2 py-1" />
                  )}
                </td>
                <td className="p-2">
                  <input type="number" value={l.quantity} onChange={(e) => setLineField(i, 'quantity', e.target.value)}
                    min="0" step="0.01" className="w-full text-right text-sm border border-slate-200 rounded px-2 py-1" />
                </td>
                <td className="p-2">
                  <input type="number" value={l.price} onChange={(e) => setLineField(i, 'price', e.target.value)}
                    min="0" step="0.01" className="w-full text-right text-sm border border-slate-200 rounded px-2 py-1" />
                </td>
                <td className="p-2">
                  <input type="number" value={l.discountPct} onChange={(e) => setLineField(i, 'discountPct', e.target.value)}
                    min="0" max="100" step="0.01" className="w-full text-right text-sm border border-slate-200 rounded px-2 py-1" />
                </td>
                <td className="p-2">
                  <select value={l.taxRate} onChange={(e) => setLineField(i, 'taxRate', e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded px-2 py-1">
                    <option value="18">18%</option>
                    <option value="0">0%</option>
                  </select>
                </td>
                <td className={tdNum}>{fmt(lineSubtotal(l))}</td>
                <td className="p-2 text-center">
                  {lines.length > 1 && (
                    <button onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                      className="text-rose-400 hover:text-rose-600 text-xs">✕</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
        <button onClick={() => setLines((prev) => [...prev, emptyLine()])}
          className="mt-3 text-sm text-indigo-600 hover:text-indigo-800">+ Agregar línea</button>

        <div className="mt-4 flex justify-end">
          <div className="w-64 space-y-1 text-sm">
            <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(t.sub)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Descuento</span><span>{fmt(t.disc)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(t.sub - t.disc)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Impuestos</span><span>{fmt(t.tax)}</span></div>
            <div className="flex justify-between font-bold text-slate-800 text-base pt-1 border-t border-slate-200">
              <span>Total</span><span>{fmt(t.total)}</span>
            </div>
          </div>
        </div>
      </SoftCard>

      {/* Notas, Términos, Observaciones */}
      {[
        { label: 'Notas', value: notes, setter: setNotes, placeholder: 'Agrega comentarios para aclarar datos de la factura, serán visibles en el PDF' },
        { label: 'Términos y condiciones', value: terms, setter: setTerms, placeholder: 'Agregue condiciones o cláusulas relacionadas con esta factura que serán visibles en el PDF' },
        { label: 'Observaciones', value: observations, setter: setObservations, placeholder: 'Este documento no tiene observaciones' },
      ].map(({ label, value, setter, placeholder }) => (
        <SoftCard key={label}>
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-medium text-slate-700">{label}</h2>
            <span className="text-slate-300 text-sm">✏</span>
          </div>
          <textarea value={value} onChange={(e) => setter(e.target.value)} placeholder={placeholder}
            rows={2} className="w-full text-sm text-slate-500 placeholder:text-slate-300 bg-transparent resize-none outline-none" />
        </SoftCard>
      ))}

      {/* Footer */}
      <div className="flex justify-end gap-3 pb-4">
        <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
      </div>

      {/* Comments placeholder */}
      <SoftCard className="text-center py-8">
        <div className="text-3xl mb-2">💬</div>
        <p className="text-sm text-slate-400">Guarda primero para poder agregar comentarios.</p>
      </SoftCard>
    </div>
  );

  // ─── Detail ─────────────────────────────────────────────────────────────────
  if (!selected) return null;
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-700">← Volver</button>
          <h1 className="text-xl font-semibold text-slate-800">
            RS-{String(selected.number).padStart(6, '0')}
          </h1>
          <Pill tone={statusTone(selected.status)}>{statusLabel(selected.status)}</Pill>
        </div>
        <div className="flex gap-2">
          {selected.status === 'ACTIVE' && (
            <Button variant="ghost" onClick={() => changeStatus(selected.id, 'PAUSED')}>Pausar</Button>
          )}
          {selected.status === 'PAUSED' && (
            <Button onClick={() => changeStatus(selected.id, 'ACTIVE')}>Reactivar</Button>
          )}
          {selected.status !== 'ENDED' && (
            <Button variant="ghost" onClick={() => changeStatus(selected.id, 'ENDED')}>Finalizar</Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <SoftCard>
          <h3 className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Recurrencia</h3>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Inicio</dt><dd>{new Date(selected.startDate).toLocaleDateString('es-DO')}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Vigencia</dt><dd>{selected.endDate ? new Date(selected.endDate).toLocaleDateString('es-DO') : 'Indefinido'}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Frecuencia</dt><dd>Cada {selected.frequency} {selected.frequency === 1 ? 'mes' : 'meses'}</dd></div>
          </dl>
        </SoftCard>
        <SoftCard>
          <h3 className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Ajustes</h3>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Generar como</dt><dd>{generateAsLabel(selected.generateAs)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">NCF</dt><dd>{NCF_TYPES.find((x) => x.value === selected.ncfType)?.label ?? selected.ncfType}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Plazo</dt><dd>{PAYMENT_TERMS.find((x) => x.value === selected.paymentTermDays)?.label ?? `${selected.paymentTermDays} días`}</dd></div>
          </dl>
        </SoftCard>
      </div>

      <SoftCard>
        <h3 className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Cliente</h3>
        <p className="text-sm font-medium text-slate-800">{selected.customer?.name ?? selected.customerName ?? '—'}</p>
        {selected.customer?.docNumber && <p className="text-xs text-slate-500">RNC/Cédula: {selected.customer.docNumber}</p>}
      </SoftCard>

      <SoftCard>
        <h3 className="text-xs font-medium text-slate-500 mb-3 uppercase tracking-wide">Líneas</h3>
        <TableShell>
          <thead className={theadClass}>
            <tr>
              <th className={thClass}>Producto</th>
              <th className={thNum}>Cant.</th>
              <th className={thNum}>Precio</th>
              <th className={thNum}>Desc %</th>
              <th className={thNum}>Imp %</th>
              <th className={thNum}>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {selected.lines.map((l) => (
              <tr key={l.id} className={trClass}>
                <td className={tdClass}>{l.description}</td>
                <td className={tdNum}>{Number(l.quantity).toFixed(2)}</td>
                <td className={tdNum}>{fmt(l.price)}</td>
                <td className={tdNum}>{Number(l.discountPct).toFixed(0)}%</td>
                <td className={tdNum}>{Number(l.taxRate).toFixed(0)}%</td>
                <td className={tdNum}>{fmt(l.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </TableShell>
        <div className="mt-4 flex justify-end">
          <div className="w-64 space-y-1 text-sm">
            <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{fmt(selected.subtotal)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Descuento</span><span>{fmt(selected.discount)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Impuestos</span><span>{fmt(selected.tax)}</span></div>
            <div className="flex justify-between font-bold text-slate-800 text-base pt-1 border-t border-slate-200">
              <span>Total</span><span>{fmt(selected.total)}</span>
            </div>
          </div>
        </div>
      </SoftCard>

      {selected.notes && (
        <SoftCard><h3 className="text-xs font-medium text-slate-500 mb-1 uppercase tracking-wide">Notas</h3><p className="text-sm text-slate-700">{selected.notes}</p></SoftCard>
      )}
    </div>
  );
}
