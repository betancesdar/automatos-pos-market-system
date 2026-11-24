'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch } from '../../../lib/api';
import { AdminShell } from '../../../components/admin/AdminShell';
import { Button, Drawer, Field, inputClass, Pill, DataTable, type Column } from '../../../components/ui';

interface Customer {
  id: string;
  name: string;
  docType: 'RNC' | 'CEDULA' | 'NONE';
  docNumber: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  creditLimit: string;
  balance: string;
  isActive: boolean;
  notes: string | null;
}

const emptyForm = {
  id: '', name: '', docType: 'NONE' as Customer['docType'], docNumber: '',
  phone: '', email: '', address: '', creditLimit: '0', notes: '',
};

const AVATAR_TONES = ['bg-indigo-100 text-indigo-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700', 'bg-rose-100 text-rose-700', 'bg-violet-100 text-violet-700', 'bg-blue-100 text-blue-700'];
const avatarTone = (s: string) => AVATAR_TONES[s.charCodeAt(0) % AVATAR_TONES.length];
const money = (n: string | number) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CustomersPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState({ ...emptyForm });
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setCustomers(await apiFetch<Customer[]>('/customers', tenantId)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
    finally { setLoading(false); }
  }, [tenantId]);
  useEffect(() => { load(); }, [load]);

  const openNew = () => { setForm({ ...emptyForm }); setShowForm(true); setError(''); };
  const openEdit = (c: Customer) => {
    setForm({ id: c.id, name: c.name, docType: c.docType, docNumber: c.docNumber ?? '', phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', creditLimit: String(c.creditLimit ?? '0'), notes: c.notes ?? '' });
    setShowForm(true); setError('');
  };

  const save = async () => {
    setSaving(true); setError('');
    try {
      const body = JSON.stringify({ name: form.name, docType: form.docType, docNumber: form.docNumber, phone: form.phone, email: form.email, address: form.address, creditLimit: parseFloat(form.creditLimit) || 0, notes: form.notes });
      if (form.id) await apiFetch(`/customers/${form.id}`, tenantId, { method: 'PUT', body });
      else await apiFetch('/customers', tenantId, { method: 'POST', body });
      setShowForm(false); load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error guardando'); }
    finally { setSaving(false); }
  };

  const deactivate = async (c: Customer) => {
    if (!confirm(`¿Desactivar a ${c.name}?`)) return;
    try { await apiFetch(`/customers/${c.id}`, tenantId, { method: 'DELETE' }); load(); }
    catch (e) { alert(e instanceof Error ? e.message : 'Error'); }
  };

  const columns: Column<Customer>[] = [
    {
      key: 'name', header: 'Nombre o razón social', sortable: true, value: (c) => c.name,
      render: (c) => (
        <div className="flex items-center gap-3">
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${avatarTone(c.name || '?')}`}>{(c.name || '?').charAt(0).toUpperCase()}</span>
          <span className={`font-medium text-slate-800 ${!c.isActive ? 'opacity-50' : ''}`}>{c.name}{!c.isActive && <span className="ml-1.5 text-xs text-slate-400">(inactivo)</span>}</span>
        </div>
      ),
    },
    { key: 'doc', header: 'Identificación', value: (c) => c.docNumber ?? '', render: (c) => c.docType !== 'NONE' && c.docNumber ? <span className="text-slate-600"><span className="text-xs text-slate-400">{c.docType}</span> {c.docNumber}</span> : <span className="text-slate-300">—</span> },
    { key: 'phone', header: 'Teléfono', value: (c) => c.phone ?? '', render: (c) => c.phone ?? <span className="text-slate-300">—</span> },
    { key: 'creditLimit', header: 'Límite crédito', align: 'right', sortable: true, value: (c) => Number(c.creditLimit), render: (c) => money(c.creditLimit) },
    { key: 'balance', header: 'Balance', align: 'right', sortable: true, value: (c) => Number(c.balance), render: (c) => <span className={Number(c.balance) > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'}>{money(c.balance)}</span> },
    { key: 'tipo', header: 'Tipo', value: () => 'Cliente', render: () => <Pill tone="indigo">Cliente</Pill> },
  ];

  return (
    <AdminShell
      title="Clientes"
      subtitle="Clientes, contacto y límite de crédito"
      actions={<Button onClick={openNew}>+ Nuevo cliente</Button>}
    >
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

      <DataTable
        columns={columns}
        rows={customers}
        getRowId={(c) => c.id}
        loading={loading}
        searchPlaceholder="Buscar por nombre, documento o teléfono…"
        searchKeys={(c) => `${c.docNumber ?? ''} ${c.phone ?? ''} ${c.email ?? ''}`}
        noun="clientes"
        emptyIcon="👤"
        emptyTitle="Sin clientes todavía"
        emptyHint="Crea el primero con «+ Nuevo cliente»."
        onRowClick={openEdit}
        rowActions={(c) => (
          <div className="flex items-center justify-end gap-1">
            <button onClick={() => openEdit(c)} title="Editar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600">✏️</button>
            {c.isActive && <button onClick={() => deactivate(c)} title="Desactivar" className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">🗑️</button>}
          </div>
        )}
      />

      <Drawer
        open={showForm}
        onClose={() => setShowForm(false)}
        title={form.id ? 'Editar cliente' : 'Nuevo cliente'}
        description="Datos de contacto y crédito"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setShowForm(false)}>Cancelar</Button><Button onClick={save} disabled={saving || !form.name.trim()}>{saving ? 'Guardando…' : 'Guardar'}</Button></div>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre / Razón social" className="sm:col-span-2"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} /></Field>
          <Field label="Tipo de documento"><select value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value as Customer['docType'] })} className={inputClass}><option value="NONE">Sin documento</option><option value="RNC">RNC</option><option value="CEDULA">Cédula</option></select></Field>
          <Field label="Número de documento"><input value={form.docNumber} onChange={(e) => setForm({ ...form, docNumber: e.target.value })} disabled={form.docType === 'NONE'} className={inputClass} /></Field>
          <Field label="Teléfono"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} /></Field>
          <Field label="Correo"><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} /></Field>
          <Field label="Dirección" className="sm:col-span-2"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputClass} /></Field>
          <Field label="Límite de crédito (RD$)"><input type="number" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} className={inputClass} /></Field>
          <Field label="Notas"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} /></Field>
        </div>
      </Drawer>
    </AdminShell>
  );
}
