'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────
interface Supplier { id: string; name: string; rnc?: string | null; phone?: string | null }

interface POLine {
  productId: string;
  description: string;
  price: string;
  discountPct: string;
  taxRate: string;
  quantity: string;
  observations: string;
}

interface SavedPO {
  id: string;
  number: number;
  status: string;
  date: string;
  deliveryDate?: string | null;
  currency: string;
  ncfType?: string | null;
  terms?: string | null;
  notes?: string | null;
  comments?: string | null;
  aiGenerated: boolean;
  total: string;
  subtotal: string;
  tax: string;
  supplier?: { id: string; name: string; rnc?: string | null } | null;
  lines: {
    id: string;
    description: string;
    price: string;
    discountPct: string;
    taxRate: string;
    quantity: string;
    observations?: string | null;
    total: string;
    product?: { id: string; name: string; stock: number } | null;
  }[];
}

interface SuggestedLine {
  productId?: string | null;
  description: string;
  suggestedQuantity: number;
  unitPrice: number;
}

const NCF_OPTIONS = [
  { value: 'B01', label: 'B01 — Crédito Fiscal' },
  { value: 'B11', label: 'B11 — Comprobante de Compras' },
  { value: 'B14', label: 'B14 — Regímenes Especiales' },
  { value: 'B15', label: 'B15 — Gubernamentales' },
  { value: 'B17', label: 'B17 — Pagos Especiales al Exterior' },
];

const TAX_OPTIONS = [
  { value: '0', label: 'Sin impuesto' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '10', label: 'ISR 10%' },
  { value: '2', label: 'ISR 2%' },
];

const STATUS_TONES: Record<string, 'emerald' | 'amber' | 'rose' | 'slate' | 'blue' | 'indigo'> = {
  DRAFT: 'slate', SENT: 'blue', APPROVED: 'indigo', RECEIVED: 'emerald', CANCELLED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Borrador', SENT: 'Enviada', APPROVED: 'Aprobada', RECEIVED: 'Recibida', CANCELLED: 'Cancelada',
};

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const emptyLine = (): POLine => ({
  productId: '', description: '', price: '0', discountPct: '0', taxRate: '0', quantity: '1', observations: '',
});

const lineTotal = (l: POLine) => {
  const base = (parseFloat(l.price) || 0) * (parseFloat(l.quantity) || 1);
  const disc = base * (parseFloat(l.discountPct) || 0) / 100;
  const tax = (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  return base - disc + tax;
};

type View = 'list' | 'new' | 'detail';

export function PurchaseOrdersPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedPO[]>([]);
  const [selected, setSelected] = useState<SavedPO | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [aiSource, setAiSource] = useState<'ai' | 'rules' | null>(null);

  // Form state
  const [supplierId, setSupplierId] = useState('');
  const [currency, setCurrency] = useState('DOP');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deliveryDate, setDeliveryDate] = useState('');
  const [ncfType, setNcfType] = useState('');
  const [terms, setTerms] = useState('');
  const [notes, setNotes] = useState('');
  const [comments, setComments] = useState('');
  const [lines, setLines] = useState<POLine[]>([emptyLine()]);

  // New supplier inline form
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupRnc, setNewSupRnc] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  const selectedSupplier = suppliers.find(s => s.id === supplierId);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const data = await apiFetch<SavedPO[]>('/purchase-orders', tenantId);
      setItems(data);
    } catch { setError('Error al cargar órdenes de compra'); }
    finally { setLoading(false); }
  }, [tenantId]);

  const loadSuppliers = useCallback(async () => {
    if (!tenantId) return;
    try {
      const data = await apiFetch<Supplier[]>('/purchasing/suppliers', tenantId);
      setSuppliers(data);
    } catch {}
  }, [tenantId]);

  useEffect(() => { loadList(); loadSuppliers(); }, [loadList, loadSuppliers]);

  // Auto-suggest NCF based on supplier
  useEffect(() => {
    if (!supplierId) { setNcfType(''); return; }
    const sup = suppliers.find(s => s.id === supplierId);
    setNcfType(sup?.rnc ? 'B01' : 'B11');
  }, [supplierId, suppliers]);

  const openNew = async () => {
    setError('');
    setSupplierId('');
    setCurrency('DOP');
    setDate(new Date().toISOString().slice(0, 10));
    setDeliveryDate('');
    setNcfType('');
    setTerms('');
    setNotes('');
    setComments('');
    setLines([emptyLine()]);
    setAiSource(null);
    setShowNewSupplier(false);
    try {
      const n = await apiFetch<number>('/purchase-orders/next-number', tenantId);
      setNextNum(n);
    } catch {}
    setView('new');
  };

  const handleGenerate = async () => {
    if (!supplierId) { setError('Selecciona un proveedor para generar sugerencia'); return; }
    setGenerating(true);
    setError('');
    try {
      const res = await apiFetch<{ lines: SuggestedLine[]; source: 'ai' | 'rules'; aiAvailable: boolean }>(
        `/purchase-orders/generate?supplierId=${supplierId}`,
        tenantId,
      );
      if (res.lines.length === 0) {
        setError('El proveedor no tiene historial de productos o todos están bien abastecidos');
        return;
      }
      setAiSource(res.source);
      setLines(res.lines.map(l => ({
        productId: l.productId ?? '',
        description: l.description,
        price: String(l.unitPrice),
        discountPct: '0',
        taxRate: '18',
        quantity: String(l.suggestedQuantity),
        observations: '',
      })));
    } catch { setError('Error al generar sugerencia'); }
    finally { setGenerating(false); }
  };

  const handleSave = async () => {
    if (!date) { setError('La fecha es requerida'); return; }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/purchase-orders', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          supplierId: supplierId || null,
          currency,
          date,
          deliveryDate: deliveryDate || null,
          ncfType: ncfType || null,
          terms: terms || null,
          notes: notes || null,
          comments: comments || null,
          aiGenerated: aiSource === 'ai',
          lines: lines.map(l => ({
            productId: l.productId || null,
            description: l.description,
            price: parseFloat(l.price) || 0,
            discountPct: parseFloat(l.discountPct) || 0,
            taxRate: parseFloat(l.taxRate) || 0,
            quantity: parseFloat(l.quantity) || 1,
            observations: l.observations || null,
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch { setError('Error al guardar la orden'); }
    finally { setSaving(false); }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      const updated = await apiFetch<SavedPO>(`/purchase-orders/${id}/status`, tenantId, {
        method: 'PATCH',
        body: JSON.stringify({ tenantId, status }),
      });
      setSelected(updated);
      await loadList();
    } catch { setError('Error al actualizar estado'); }
  };

  const handleSaveNewSupplier = async () => {
    if (!newSupName.trim()) return;
    setSavingSupplier(true);
    try {
      const created = await apiFetch<Supplier>('/purchasing/suppliers', tenantId, {
        method: 'POST',
        body: JSON.stringify({ name: newSupName.trim(), rnc: newSupRnc || null, phone: newSupPhone || null }),
      });
      await loadSuppliers();
      setSupplierId(created.id);
      setShowNewSupplier(false);
      setNewSupName(''); setNewSupRnc(''); setNewSupPhone('');
    } catch { setError('Error al crear proveedor'); }
    finally { setSavingSupplier(false); }
  };

  const updateLine = (i: number, field: keyof POLine, val: string) => {
    setLines(prev => prev.map((l, idx) => idx === i ? { ...l, [field]: val } : l));
  };

  const grandTotal = lines.reduce((acc, l) => acc + lineTotal(l), 0);

  // ── Stats ────────────────────────────────────────────────────────────────────
  const stats = {
    drafts: items.filter(i => i.status === 'DRAFT').length,
    sent: items.filter(i => i.status === 'SENT').length,
    approved: items.filter(i => i.status === 'APPROVED').length,
  };

  // ── List view ────────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="space-y-6">
        <SectionHeader
          title="Órdenes de compra"
          actions={
            canManage && (
              <Button size="sm" onClick={openNew}>+ Nueva orden</Button>
            )
          }
        />
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Borradores', value: stats.drafts, tone: 'slate' },
            { label: 'Enviadas', value: stats.sent, tone: 'blue' },
            { label: 'Aprobadas', value: stats.approved, tone: 'indigo' },
          ].map(s => (
            <SoftCard key={s.label} className="text-center">
              <p className="text-2xl font-bold">{s.value}</p>
              <p className="text-sm text-gray-500">{s.label}</p>
            </SoftCard>
          ))}
        </div>

        {loading ? (
          <p className="text-sm text-gray-500">Cargando…</p>
        ) : items.length === 0 ? (
          <EmptyState title="Sin órdenes" hint="Crea tu primera orden de compra para comenzar" />
        ) : (
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>No.</th>
                <th className={thClass}>Proveedor</th>
                <th className={thClass}>Fecha</th>
                <th className={thClass}>Entrega</th>
                <th className={thClass}>NCF</th>
                <th className={thClass}>Estado</th>
                <th className={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map(po => (
                <tr
                  key={po.id}
                  className={trClass + ' cursor-pointer'}
                  onClick={async () => {
                    const full = await apiFetch<SavedPO>(`/purchase-orders/${po.id}`, tenantId);
                    setSelected(full);
                    setView('detail');
                  }}
                >
                  <td className={tdClass}>OC-{String(po.number).padStart(6, '0')}</td>
                  <td className={tdClass}>{po.supplier?.name ?? '—'}</td>
                  <td className={tdClass}>{po.date?.slice(0, 10) ?? '—'}</td>
                  <td className={tdClass}>{po.deliveryDate?.slice(0, 10) ?? '—'}</td>
                  <td className={tdClass}>{po.ncfType ?? '—'}</td>
                  <td className={tdClass}>
                    <Pill tone={STATUS_TONES[po.status] ?? 'slate'}>{STATUS_LABELS[po.status] ?? po.status}</Pill>
                    {po.aiGenerated && <span className="ml-1 text-xs text-purple-600">✨ IA</span>}
                  </td>
                  <td className={tdNum}>{money(po.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </div>
    );
  }

  // ── New form ─────────────────────────────────────────────────────────────────
  if (view === 'new') {
    return (
      <div className="space-y-6">
        <SectionHeader
          title={`Nueva orden OC-${String(nextNum ?? 1).padStart(6, '0')}`}
          actions={
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
              <Button onClick={handleSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
            </div>
          }
        />
        {error && <p className="text-sm text-red-600">{error}</p>}

        {/* Header: currency + warehouse */}
        <div className="flex gap-4 items-center text-sm">
          <Field label="Moneda">
            <select className={inputClass} value={currency} onChange={e => setCurrency(e.target.value)}>
              <option value="DOP">DOP — Peso Dominicano</option>
              <option value="USD">USD — Dólar Americano</option>
            </select>
          </Field>
          <div className="pt-5 text-gray-500">Almacén: <strong>Principal</strong></div>
        </div>

        <SoftCard>
          <div className="grid grid-cols-2 gap-4">
            {/* Supplier */}
            <div className="col-span-2">
              <Field label="Proveedor *">
                <div className="flex gap-2">
                  <select
                    className={inputClass}
                    value={supplierId}
                    onChange={e => setSupplierId(e.target.value)}
                  >
                    <option value="">Selecciona un proveedor</option>
                    {suppliers.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="text-xs text-blue-600 hover:underline whitespace-nowrap"
                    onClick={() => setShowNewSupplier(v => !v)}
                  >
                    + Nuevo proveedor
                  </button>
                </div>
              </Field>
              {showNewSupplier && (
                <div className="mt-2 p-3 bg-blue-50 rounded-lg space-y-2 border border-blue-200">
                  <p className="text-xs font-medium text-blue-700">Crear nuevo proveedor</p>
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Nombre *">
                      <input className={inputClass} value={newSupName} onChange={e => setNewSupName(e.target.value)} placeholder="Distribuidora XYZ" />
                    </Field>
                    <Field label="RNC / Cédula">
                      <input className={inputClass} value={newSupRnc} onChange={e => setNewSupRnc(e.target.value)} placeholder="101-00000-0" />
                    </Field>
                    <Field label="Teléfono">
                      <input className={inputClass} value={newSupPhone} onChange={e => setNewSupPhone(e.target.value)} placeholder="809-000-0000" />
                    </Field>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={handleSaveNewSupplier} disabled={savingSupplier || !newSupName.trim()}>
                      {savingSupplier ? 'Guardando…' : 'Crear proveedor'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowNewSupplier(false)}>Cancelar</Button>
                  </div>
                </div>
              )}
            </div>

            <Field label="RNC / Cédula">
              <input className={inputClass} readOnly value={selectedSupplier?.rnc ?? ''} placeholder="Autocompletado" />
            </Field>
            <Field label="Teléfono">
              <input className={inputClass} readOnly value={selectedSupplier?.phone ?? ''} placeholder="Autocompletado" />
            </Field>

            <Field label="Fecha *">
              <input type="date" className={inputClass} value={date} onChange={e => setDate(e.target.value)} />
            </Field>
            <Field label="Fecha de entrega">
              <input type="date" className={inputClass} value={deliveryDate} onChange={e => setDeliveryDate(e.target.value)} />
            </Field>

            <div className="col-span-2">
              <Field label="Tipo de comprobante (NCF)">
                <select className={inputClass} value={ncfType} onChange={e => setNcfType(e.target.value)}>
                  <option value="">Sin comprobante</option>
                  {NCF_OPTIONS.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Field>
            </div>
          </div>

          {/* AI generate button */}
          <div className="mt-4 flex items-center gap-3">
            <Button
              variant="ghost"
              onClick={handleGenerate}
              disabled={generating || !supplierId}
              className="border border-purple-300 text-purple-700 hover:bg-purple-50"
            >
              {generating ? 'Generando…' : '✨ Generar con IA'}
            </Button>
            {aiSource === 'ai' && (
              <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">Generado por IA</span>
            )}
            {aiSource === 'rules' && (
              <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">Sugerido por stock</span>
            )}
          </div>
        </SoftCard>

        {/* Lines */}
        <SoftCard>
          <p className="font-medium text-sm mb-3">Productos / Servicios</p>
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Concepto</th>
                <th className={thNum}>Precio</th>
                <th className={thNum}>Desc%</th>
                <th className={thNum}>Impuesto</th>
                <th className={thNum}>Cantidad</th>
                <th className={thClass}>Observaciones</th>
                <th className={thNum}>Total</th>
                <th className={thClass}></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className={trClass}>
                  <td className={tdClass}>
                    <input
                      className={inputClass}
                      value={l.description}
                      onChange={e => updateLine(i, 'description', e.target.value)}
                      placeholder="Descripción del producto"
                    />
                  </td>
                  <td className={tdNum}>
                    <input type="number" className={inputClass + ' text-right'} value={l.price} onChange={e => updateLine(i, 'price', e.target.value)} min="0" step="0.01" />
                  </td>
                  <td className={tdNum}>
                    <input type="number" className={inputClass + ' text-right'} value={l.discountPct} onChange={e => updateLine(i, 'discountPct', e.target.value)} min="0" max="100" step="0.1" />
                  </td>
                  <td className={tdNum}>
                    <select className={inputClass} value={l.taxRate} onChange={e => updateLine(i, 'taxRate', e.target.value)}>
                      {TAX_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </td>
                  <td className={tdNum}>
                    <input type="number" className={inputClass + ' text-right'} value={l.quantity} onChange={e => updateLine(i, 'quantity', e.target.value)} min="1" step="1" />
                  </td>
                  <td className={tdClass}>
                    <input className={inputClass} value={l.observations} onChange={e => updateLine(i, 'observations', e.target.value)} />
                  </td>
                  <td className={tdNum}>{money(lineTotal(l))}</td>
                  <td className={tdClass}>
                    {lines.length > 1 && (
                      <button onClick={() => setLines(prev => prev.filter((_, idx) => idx !== i))} className="text-red-500 hover:text-red-700 text-xs">✕</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <button
            type="button"
            className="mt-2 text-sm text-blue-600 hover:underline"
            onClick={() => setLines(prev => [...prev, emptyLine()])}
          >
            + Agregar línea
          </button>

          <div className="mt-4 flex justify-end gap-8 text-sm">
            <span className="text-gray-500">Subtotal</span>
            <span className="font-medium">{money(grandTotal)}</span>
          </div>
        </SoftCard>

        {/* Terms + Notes */}
        <div className="grid grid-cols-2 gap-4">
          <SoftCard>
            <Field label="Términos y condiciones">
              <textarea
                className={inputClass + ' min-h-[80px]'}
                value={terms}
                onChange={e => setTerms(e.target.value)}
                placeholder="Condiciones de pago, entrega, etc."
              />
            </Field>
          </SoftCard>
          <SoftCard>
            <Field label="Notas">
              <textarea
                className={inputClass + ' min-h-[80px]'}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Instrucciones adicionales para el proveedor"
              />
            </Field>
          </SoftCard>
        </div>

        <SoftCard>
          <Field label="Comentarios internos">
            <textarea
              className={inputClass + ' min-h-[60px]'}
              value={comments}
              onChange={e => setComments(e.target.value)}
              placeholder="Notas internas sobre esta orden…"
            />
          </Field>
        </SoftCard>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar orden'}</Button>
        </div>
      </div>
    );
  }

  // ── Detail view ───────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    const po = selected;
    const nextActions: { label: string; status: string; variant?: 'ghost' }[] = [];
    if (po.status === 'DRAFT') nextActions.push({ label: 'Enviar al proveedor', status: 'SENT' });
    if (po.status === 'SENT') nextActions.push({ label: 'Aprobar', status: 'APPROVED' });
    if (po.status === 'APPROVED') nextActions.push({ label: 'Marcar como recibida', status: 'RECEIVED' });
    if (!['RECEIVED', 'CANCELLED'].includes(po.status)) nextActions.push({ label: 'Cancelar', status: 'CANCELLED', variant: 'ghost' });

    return (
      <div className="space-y-6">
        <SectionHeader
          title={`Orden OC-${String(po.number).padStart(6, '0')}`}
          actions={
            <div className="flex gap-2 items-center">
              <Pill tone={STATUS_TONES[po.status] ?? 'slate'}>{STATUS_LABELS[po.status] ?? po.status}</Pill>
              {po.aiGenerated && <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">✨ IA</span>}
              {nextActions.map(a => (
                <Button
                  key={a.status}
                  size="sm"
                  variant={a.variant}
                  onClick={() => handleStatusChange(po.id, a.status)}
                >
                  {a.label}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => setView('list')}>← Volver</Button>
            </div>
          }
        />
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="grid grid-cols-3 gap-4">
          <SoftCard>
            <p className="text-xs text-gray-500">Proveedor</p>
            <p className="font-semibold">{po.supplier?.name ?? '—'}</p>
            {po.supplier?.rnc && <p className="text-xs text-gray-500">RNC: {po.supplier.rnc}</p>}
          </SoftCard>
          <SoftCard>
            <p className="text-xs text-gray-500">Fecha / Entrega</p>
            <p className="font-semibold">{po.date?.slice(0, 10)}</p>
            {po.deliveryDate && <p className="text-xs text-gray-500">Entrega: {po.deliveryDate.slice(0, 10)}</p>}
          </SoftCard>
          <SoftCard>
            <p className="text-xs text-gray-500">Total</p>
            <p className="font-semibold text-lg">{money(po.total)}</p>
            {po.ncfType && <p className="text-xs text-gray-500">NCF: {po.ncfType}</p>}
          </SoftCard>
        </div>

        <SoftCard>
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Concepto</th>
                <th className={thNum}>Precio</th>
                <th className={thNum}>Desc%</th>
                <th className={thNum}>Impuesto</th>
                <th className={thNum}>Cantidad</th>
                <th className={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map(l => (
                <tr key={l.id} className={trClass}>
                  <td className={tdClass}>{l.description}</td>
                  <td className={tdNum}>{money(l.price)}</td>
                  <td className={tdNum}>{parseFloat(l.discountPct)}%</td>
                  <td className={tdNum}>{parseFloat(l.taxRate)}%</td>
                  <td className={tdNum}>{parseFloat(l.quantity)}</td>
                  <td className={tdNum}>{money(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <div className="mt-4 flex justify-end gap-8 text-sm">
            <span className="text-gray-500">Impuestos</span>
            <span>{money(po.tax)}</span>
          </div>
          <div className="flex justify-end gap-8 text-sm font-semibold mt-1">
            <span>Total</span>
            <span>{money(po.total)}</span>
          </div>
        </SoftCard>

        {(po.terms || po.notes) && (
          <div className="grid grid-cols-2 gap-4">
            {po.terms && (
              <SoftCard>
                <p className="text-xs font-medium text-gray-500 mb-1">Términos y condiciones</p>
                <p className="text-sm whitespace-pre-wrap">{po.terms}</p>
              </SoftCard>
            )}
            {po.notes && (
              <SoftCard>
                <p className="text-xs font-medium text-gray-500 mb-1">Notas</p>
                <p className="text-sm whitespace-pre-wrap">{po.notes}</p>
              </SoftCard>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
}
