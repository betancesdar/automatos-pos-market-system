'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

interface Account { id: string; code: string; name: string }
interface BankAccount { id: string; name: string; type: string }
interface Contact { id: string; name: string; rnc?: string | null; type: 'SUPPLIER' | 'CUSTOMER' }

interface Line {
  accountId: string; description: string; price: string; taxRate: string; quantity: string;
}

interface SavedLine {
  id: string; accountId: string; description?: string | null;
  price: string; taxRate: string; quantity: string; total: string;
  account: { id: string; code: string; name: string };
}

interface SavedRP {
  id: string; number: number; numberType: string; status: string;
  startDate: string; endDate?: string | null; frequency: number;
  paymentMethod?: string | null; notes?: string | null;
  contactType?: string | null; contactId?: string | null; contactName?: string | null;
  total: string; subtotal: string; tax: string;
  bankAccount?: { id: string; name: string } | null;
  lines: SavedLine[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Sin impuesto' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '10', label: 'ISR 10%' },
  { value: '2', label: 'ISR 2%' },
  { value: '0.15', label: 'ITBIS 1.5%' },
];

const NUMBER_TYPES = [
  { value: 'GASTO', label: 'Gasto' },
  { value: 'NCF17', label: 'Comprobante Fiscal 17' },
  { value: 'MENOR', label: 'Gastos menores 13' },
];

const PAYMENT_METHODS = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'TRANSFERENCIA', label: 'Transferencia' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'TARJETA', label: 'Tarjeta' },
];

const STATUS_TONES: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  ACTIVE: 'emerald', PAUSED: 'amber', ENDED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Activo', PAUSED: 'Pausado', ENDED: 'Finalizado',
};

const lineTotal = (l: Line) => {
  const price = parseFloat(l.price) || 0;
  const qty = parseFloat(l.quantity) || 1;
  const tax = parseFloat(l.taxRate) || 0;
  return price * qty * (1 + tax / 100);
};

const emptyLine = (): Line => ({ accountId: '', description: '', price: '0', taxRate: '0', quantity: '1' });

type View = 'list' | 'new' | 'detail';

export function RecurringPaymentsPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedRP[]>([]);
  const [selected, setSelected] = useState<SavedRP | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form
  const [numberType, setNumberType] = useState('GASTO');
  const [bankAccountId, setBankAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [contactId, setContactId] = useState('');
  const [contactType, setContactType] = useState('');
  const [contactName, setContactName] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [frequency, setFrequency] = useState('1');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);

  // New contact inline
  const [showNewContact, setShowNewContact] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactRnc, setNewContactRnc] = useState('');
  const [newContactKind, setNewContactKind] = useState<'SUPPLIER' | 'CUSTOMER'>('SUPPLIER');
  const [savingContact, setSavingContact] = useState(false);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const data = await apiFetch<SavedRP[]>('/recurring-payments', tenantId);
      setItems(Array.isArray(data) ? data : []);
    } catch { setItems([]); }
    setLoading(false);
  }, [tenantId]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [accs, bks, suppliers, customers, num] = await Promise.all([
        apiFetch<Account[]>('/accounting/accounts', tenantId),
        apiFetch<BankAccount[]>('/banks/accounts', tenantId),
        apiFetch<{ id: string; name: string; rnc?: string | null }[]>('/purchasing/suppliers', tenantId),
        apiFetch<{ id: string; name: string }[]>('/customers', tenantId),
        apiFetch<{ next: number }>('/recurring-payments/next-number', tenantId),
      ]);
      setAccounts(Array.isArray(accs) ? accs : []);
      setBanks(Array.isArray(bks) ? bks : []);
      const allContacts: Contact[] = [
        ...(Array.isArray(suppliers) ? suppliers.map((s) => ({ ...s, type: 'SUPPLIER' as const })) : []),
        ...(Array.isArray(customers) ? customers.map((c) => ({ ...c, type: 'CUSTOMER' as const })) : []),
      ];
      setContacts(allContacts);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = () => {
    loadMeta();
    setNumberType('GASTO'); setBankAccountId(''); setPaymentMethod('');
    setNotes(''); setContactId(''); setContactType(''); setContactName('');
    setStartDate(new Date().toISOString().slice(0, 10)); setEndDate('');
    setFrequency('1'); setLines([emptyLine()]); setError('');
    setShowNewContact(false); setNewContactName(''); setNewContactRnc('');
    setView('new');
  };

  const handleContactSelect = (val: string) => {
    if (val === '__new__') { setShowNewContact(true); setContactId(''); setContactName(''); return; }
    setShowNewContact(false);
    const c = contacts.find((x) => x.id === val);
    if (c) { setContactId(c.id); setContactType(c.type); setContactName(c.name); }
    else { setContactId(''); setContactType(''); setContactName(''); }
  };

  const saveNewContact = async () => {
    if (!newContactName.trim()) return;
    setSavingContact(true);
    try {
      const endpoint = newContactKind === 'SUPPLIER' ? '/purchasing/suppliers' : '/customers';
      const body = newContactKind === 'SUPPLIER'
        ? { name: newContactName.trim(), rnc: newContactRnc.trim() || undefined }
        : { name: newContactName.trim(), rnc: newContactRnc.trim() || undefined };
      const created = await apiFetch<{ id: string; name: string }>(endpoint, tenantId, {
        method: 'POST', body: JSON.stringify(body),
      });
      const newC: Contact = { id: created.id, name: created.name, type: newContactKind };
      setContacts((prev) => [...prev, newC]);
      setContactId(created.id); setContactType(newContactKind); setContactName(created.name);
      setShowNewContact(false); setNewContactName(''); setNewContactRnc('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al crear contacto'); }
    setSavingContact(false);
  };

  const handleSave = async () => {
    setError('');
    const validLines = lines.filter((l) => l.accountId && parseFloat(l.price) > 0);
    if (validLines.length === 0) { setError('Agrega al menos una línea con cuenta y precio'); return; }
    if (!startDate) { setError('La fecha de inicio es obligatoria'); return; }
    if (!frequency || parseInt(frequency) < 1) { setError('La frecuencia debe ser al menos 1 mes'); return; }
    setSaving(true);
    try {
      await apiFetch('/recurring-payments', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          numberType,
          bankAccountId: bankAccountId || null,
          paymentMethod: paymentMethod || null,
          notes: notes || null,
          contactType: contactType || null,
          contactId: contactId || null,
          contactName: contactName || null,
          startDate,
          endDate: endDate || null,
          frequency: parseInt(frequency),
          lines: validLines.map((l) => ({
            accountId: l.accountId,
            description: l.description || null,
            price: parseFloat(l.price),
            taxRate: parseFloat(l.taxRate),
            quantity: parseFloat(l.quantity) || 1,
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al guardar'); }
    setSaving(false);
  };

  const changeStatus = async (id: string, status: string) => {
    try {
      await apiFetch(`/recurring-payments/${id}/status`, tenantId, {
        method: 'PATCH', body: JSON.stringify({ tenantId, status }),
      });
      await loadList();
      if (selected?.id === id) setSelected((prev) => prev ? { ...prev, status } : null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al actualizar estado'); }
  };

  const updateLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, idx) => idx === i ? { ...l, ...patch } : l));

  const grandTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const subtotalAmt = lines.reduce((s, l) => s + (parseFloat(l.price) || 0) * (parseFloat(l.quantity) || 1), 0);
  const taxAmt = grandTotal - subtotalAmt;

  // ── List ───────────────────────────────────────────────────────────────────────
  if (view === 'list') {
    const active = items.filter((i) => i.status === 'ACTIVE');
    const paused = items.filter((i) => i.status === 'PAUSED');
    const ended = items.filter((i) => i.status === 'ENDED');
    const totalActive = active.reduce((s, i) => s + parseFloat(i.total), 0);

    return (
      <div className="space-y-5">
        <SectionHeader
          title="Pagos recurrentes"
          description="Programa pagos que se repiten automáticamente según la frecuencia configurada"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nuevo pago programado</Button>}
        />

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Programados activos', value: active.length, sub: money(totalActive) + '/ciclo', color: 'text-emerald-600' },
            { label: 'Pausados', value: paused.length, color: 'text-amber-600' },
            { label: 'Finalizados', value: ended.length, color: 'text-slate-400' },
          ].map((s) => (
            <SoftCard key={s.label} className="p-4">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className={`text-2xl font-semibold mt-1 ${s.color}`}>{s.value}</p>
              {s.sub && <p className="text-xs text-slate-400 mt-0.5">{s.sub}</p>}
            </SoftCard>
          ))}
        </div>

        <SoftCard>
          {loading ? (
            <p className="p-6 text-center text-sm text-slate-400">Cargando…</p>
          ) : items.length === 0 ? (
            <EmptyState icon="🔁" title="Sin pagos programados" hint="Configura tu primer pago recurrente." />
          ) : (
            <TableShell>
              <thead className={theadClass}>
                <tr>
                  <th className={thClass}>No.</th>
                  <th className={thClass}>Contacto</th>
                  <th className={thClass}>Inicio</th>
                  <th className={thClass}>Frecuencia</th>
                  <th className={thClass}>Cuenta</th>
                  <th className={thClass}>Estado</th>
                  <th className={thNum}>Total/ciclo</th>
                </tr>
              </thead>
              <tbody>
                {items.map((rp) => (
                  <tr key={rp.id} className={trClass} onClick={() => { setSelected(rp); setView('detail'); }}>
                    <td className={tdClass}>RP-{String(rp.number).padStart(6, '0')}</td>
                    <td className={`${tdClass} max-w-[160px] truncate`}>{rp.contactName ?? '—'}</td>
                    <td className={tdClass}>{new Date(rp.startDate).toLocaleDateString('es-DO')}</td>
                    <td className={tdClass}>Cada {rp.frequency} {rp.frequency === 1 ? 'mes' : 'meses'}</td>
                    <td className={tdClass}>{rp.bankAccount?.name ?? '—'}</td>
                    <td className={tdClass}><Pill tone={STATUS_TONES[rp.status] ?? 'slate'}>{STATUS_LABELS[rp.status] ?? rp.status}</Pill></td>
                    <td className={tdNum}>{money(rp.total)}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </SoftCard>
      </div>
    );
  }

  // ── New form ───────────────────────────────────────────────────────────────────
  if (view === 'new') {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center gap-3">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nuevo pago recurrente</h2>
          {nextNum !== null && (
            <span className="ml-auto text-sm text-slate-500">
              No. <span className="font-mono font-semibold text-slate-700">RP-{String(nextNum).padStart(6, '0')}</span>
            </span>
          )}
        </div>
        <p className="text-sm text-slate-500 -mt-3">Programa pagos periódicos que se repiten según la frecuencia indicada.</p>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        <SoftCard className="space-y-4">
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            {/* left column */}
            <div className="space-y-4">
              <Field label="Numeración *">
                <select value={numberType} onChange={(e) => setNumberType(e.target.value)} className={inputClass}>
                  {NUMBER_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <Field label="Cuenta bancaria">
                <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className={inputClass}>
                  <option value="">— Sin cuenta —</option>
                  {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
              <Field label="Forma de pago *">
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                  <option value="">Seleccionar</option>
                  {PAYMENT_METHODS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <Field label="Observaciones">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
                  className={`${inputClass} resize-none`} />
              </Field>
            </div>

            {/* right column */}
            <div className="space-y-4">
              <Field label="Contacto">
                <select value={contactId || (showNewContact ? '__new__' : '')}
                  onChange={(e) => handleContactSelect(e.target.value)} className={inputClass}>
                  <option value="">— Sin contacto —</option>
                  <optgroup label="Proveedores">
                    {contacts.filter((c) => c.type === 'SUPPLIER').map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.rnc ? ` (${c.rnc})` : ''}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Clientes">
                    {contacts.filter((c) => c.type === 'CUSTOMER').map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </optgroup>
                  <option value="__new__">+ Crear nuevo contacto</option>
                </select>
              </Field>

              {showNewContact && (
                <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-indigo-700">Nuevo contacto</p>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={newContactKind}
                      onChange={(e) => setNewContactKind(e.target.value as 'SUPPLIER' | 'CUSTOMER')}
                      className={`${inputClass} text-xs`}>
                      <option value="SUPPLIER">Proveedor</option>
                      <option value="CUSTOMER">Cliente</option>
                    </select>
                    <input placeholder="RNC (opcional)" value={newContactRnc}
                      onChange={(e) => setNewContactRnc(e.target.value)}
                      className={`${inputClass} text-xs`} />
                  </div>
                  <input placeholder="Nombre *" value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    className={`${inputClass} text-xs w-full`} />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={saveNewContact} disabled={savingContact || !newContactName.trim()}>
                      {savingContact ? 'Guardando…' : 'Crear'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowNewContact(false)}>Cancelar</Button>
                  </div>
                </div>
              )}

              <Field label="Fecha de inicio *">
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
              </Field>
              <Field label="Vigencia hasta">
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
              </Field>
              <Field label="Frecuencia (meses) *">
                <input type="number" min="1" max="60" value={frequency}
                  onChange={(e) => setFrequency(e.target.value)} className={inputClass} />
              </Field>
            </div>
          </div>
          <p className="text-xs text-slate-400 text-right">Los campos marcados con * son obligatorios.</p>
        </SoftCard>

        {/* Líneas */}
        <SoftCard className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  {['Concepto', 'Precio', 'Impuesto', 'Cantidad', 'Observaciones', 'Total'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="px-2 py-2">
                      <select value={l.accountId} onChange={(e) => updateLine(i, { accountId: e.target.value })}
                        className={`${inputClass} w-44`}>
                        <option value="">Seleccionar</option>
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input type="number" min="0" step="0.01" placeholder="Precio" value={l.price}
                        onChange={(e) => updateLine(i, { price: e.target.value })}
                        className={`${inputClass} w-24`} />
                    </td>
                    <td className="px-2 py-2">
                      <select value={l.taxRate} onChange={(e) => updateLine(i, { taxRate: e.target.value })}
                        className={`${inputClass} w-32`}>
                        {TAX_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input type="number" min="1" step="1" value={l.quantity}
                        onChange={(e) => updateLine(i, { quantity: e.target.value })}
                        className={`${inputClass} w-20`} />
                    </td>
                    <td className="px-2 py-2">
                      <input type="text" value={l.description}
                        onChange={(e) => updateLine(i, { description: e.target.value })}
                        placeholder="Descripción" className={`${inputClass} w-32`} />
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-slate-700 whitespace-nowrap">
                      RD${lineTotal(l).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-2 py-2">
                      {lines.length > 1 && (
                        <button onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}
                          className="text-slate-300 hover:text-rose-400 text-lg">×</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button onClick={() => setLines((ls) => [...ls, emptyLine()])}
            className="flex items-center gap-1.5 text-sm text-teal-600 hover:text-teal-700 font-medium">
            <span className="text-lg leading-none">⊕</span> Agregar concepto
          </button>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <div className="space-y-1 text-sm w-52">
              <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money(subtotalAmt)}</span></div>
              {taxAmt > 0 && <div className="flex justify-between text-slate-500"><span>Impuestos</span><span>{money(taxAmt)}</span></div>}
              <div className="flex justify-between font-semibold text-slate-800 pt-1 border-t border-slate-200">
                <span>Total</span><span>{money(grandTotal)}</span>
              </div>
            </div>
          </div>
        </SoftCard>

        <div className="flex justify-end gap-3 pb-6">
          <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </div>
    );
  }

  // ── Detail ─────────────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
            <h2 className="text-xl font-semibold text-slate-800">
              RP-{String(selected.number).padStart(6, '0')}
            </h2>
            <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>
          </div>
          {canManage && (
            <div className="flex gap-2">
              {selected.status === 'ACTIVE' && <Button variant="secondary" size="sm" onClick={() => changeStatus(selected.id, 'PAUSED')}>Pausar</Button>}
              {selected.status === 'PAUSED' && <Button variant="primary" size="sm" onClick={() => changeStatus(selected.id, 'ACTIVE')}>Reactivar</Button>}
              {selected.status !== 'ENDED' && <Button variant="danger" size="sm" onClick={() => changeStatus(selected.id, 'ENDED')}>Finalizar</Button>}
            </div>
          )}
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Contacto', value: selected.contactName ?? '—' },
            { label: 'Inicio', value: new Date(selected.startDate).toLocaleDateString('es-DO') },
            { label: 'Frecuencia', value: `Cada ${selected.frequency} ${selected.frequency === 1 ? 'mes' : 'meses'}` },
            { label: 'Vigencia hasta', value: selected.endDate ? new Date(selected.endDate).toLocaleDateString('es-DO') : 'Sin vencimiento' },
            { label: 'Cuenta bancaria', value: selected.bankAccount?.name ?? '—' },
            { label: 'Numeración', value: NUMBER_TYPES.find((n) => n.value === selected.numberType)?.label ?? selected.numberType },
          ].map((c) => (
            <SoftCard key={c.label} className="p-4">
              <p className="text-xs text-slate-500">{c.label}</p>
              <p className="text-sm font-medium text-slate-800 mt-1">{c.value}</p>
            </SoftCard>
          ))}
        </div>

        <SoftCard>
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Cuenta contable</th>
                <th className={thClass}>Observaciones</th>
                <th className={thClass}>Impuesto</th>
                <th className={thClass}>Cant.</th>
                <th className={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {selected.lines.map((l) => (
                <tr key={l.id} className={trClass}>
                  <td className={tdClass}>{l.account.code} — {l.account.name}</td>
                  <td className={tdClass}>{l.description ?? '—'}</td>
                  <td className={tdClass}>{parseFloat(l.taxRate) > 0 ? `${l.taxRate}%` : '—'}</td>
                  <td className={tdClass}>{l.quantity}</td>
                  <td className={tdNum}>{money(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <div className="flex justify-end px-4 py-3 border-t border-slate-100 gap-8 text-sm">
            <span className="text-slate-500">Subtotal <strong className="text-slate-700 ml-2">{money(selected.subtotal)}</strong></span>
            {parseFloat(selected.tax) > 0 && <span className="text-slate-500">Impuestos <strong className="text-slate-700 ml-2">{money(selected.tax)}</strong></span>}
            <span className="font-semibold text-slate-800">Total {money(selected.total)}</span>
          </div>
        </SoftCard>
      </div>
    );
  }

  return null;
}
