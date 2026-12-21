'use client';

import { useEffect, useState, useRef } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState, Pill, Money,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass,
} from '../ui';

type EcfConfig = { enabled: boolean; platformEnabled: boolean };

type ReceivedDoc = {
  id: string;
  tipoEcf: string;
  encf: string;
  senderRnc: string;
  senderName: string | null;
  issueDate: string;
  receivedAt: string;
  totalAmount: string;
  totalItbis: string;
  dgiiStatus: string | null;
  commercialStatus: string;
  source: string;
  convertedAt: string | null;
  purchaseInvoiceId: string | null;
};

type DocDetail = ReceivedDoc & {
  codigoSeguridad: string | null;
  currency: string;
  xmlContent: string | null;
  commercialReason: string | null;
  receiverRnc: string | null;
};

type Kpis = {
  pending: number;
  approvedThisMonth: number;
  rejectedThisMonth: number;
  itbisAcreditable: number;
};

const DGII_TONE: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  ACCEPTED: 'emerald',
  PENDING: 'amber',
  REJECTED: 'rose',
};

const COM_TONE: Record<string, 'emerald' | 'amber' | 'rose'> = {
  APPROVED: 'emerald',
  PENDING: 'amber',
  REJECTED: 'rose',
};

const COM_LABEL: Record<string, string> = {
  APPROVED: 'Aprobado',
  PENDING: 'Pendiente',
  REJECTED: 'Rechazado',
};

const SOURCE_LABEL: Record<string, string> = {
  WEBHOOK: 'Webhook',
  MANUAL_SYNC: 'Sync manual',
  XML_UPLOAD: 'XML cargado',
};

function fmt(d: string) {
  return new Date(d).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function EcfReceptionPanel({ tenantId }: { tenantId: string }) {

  const [config, setConfig] = useState<EcfConfig | null>(null);
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [docs, setDocs] = useState<ReceivedDoc[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [selected, setSelected] = useState<DocDetail | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [acting, setActing] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const xmlInputRef = useRef<HTMLInputElement>(null);

  const loadConfig = async () => {
    try {
      const c = await apiFetch<EcfConfig>('ecf/config', tenantId);
      setConfig(c);
    } catch { setConfig({ enabled: false, platformEnabled: false }); }
  };

  const loadKpis = async () => {
    try {
      const k = await apiFetch<Kpis>('ecf/received/kpis', tenantId);
      setKpis(k);
    } catch { /* non-fatal */ }
  };

  const loadDocs = async (p = page) => {
    try {
      const qs = new URLSearchParams({ page: String(p) });
      if (status !== 'ALL') qs.set('status', status);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (search) qs.set('search', search);
      const res = await apiFetch<{ data: ReceivedDoc[]; total: number }>(`ecf/received?${qs}`, tenantId);
      setDocs(res.data);
      setTotal(res.total);
    } catch { /* non-fatal */ }
  };

  useEffect(() => { loadConfig(); }, [tenantId]);
  useEffect(() => {
    if (config?.enabled) { loadKpis(); loadDocs(1); setPage(1); }
  }, [config, status, from, to]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadDocs(1);
    setPage(1);
  };

  const openDetail = async (id: string) => {
    try {
      const d = await apiFetch<DocDetail>(`ecf/received/${id}`, tenantId);
      setSelected(d);
      setRejectMode(false);
      setRejectReason('');
    } catch { /* ignore */ }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced: number; skipped: number }>('ecf/received/sync', tenantId, { method: 'POST' });
      alert(`Sincronización completada: ${res.synced} nuevos, ${res.skipped} ya existían.`);
      loadDocs(page);
      loadKpis();
    } catch (e) {
      alert(`Error: ${e instanceof Error ? e.message : 'No se pudo sincronizar'}`);
    } finally { setSyncing(false); }
  };

  const handleXmlUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      await apiFetch('ecf/received/upload-xml', tenantId, { method: 'POST', body: form });
      loadDocs(page);
      loadKpis();
    } catch (err) {
      alert(`Error al procesar XML: ${err instanceof Error ? err.message : 'Error desconocido'}`);
    } finally {
      if (xmlInputRef.current) xmlInputRef.current.value = '';
    }
  };

  const handleApprove = async () => {
    if (!selected) return;
    setActing(true);
    try {
      await apiFetch(`ecf/received/${selected.id}/commercial-approval`, tenantId, {
        method: 'POST',
        body: JSON.stringify({ approved: true }),
      });
      await openDetail(selected.id);
      loadKpis();
      loadDocs(page);
    } catch (e) {
      alert(`Error: ${e instanceof Error ? e.message : 'No se pudo aprobar'}`);
    } finally { setActing(false); }
  };

  const handleReject = async () => {
    if (!selected || !rejectReason.trim()) return;
    setActing(true);
    try {
      await apiFetch(`ecf/received/${selected.id}/commercial-approval`, tenantId, {
        method: 'POST',
        body: JSON.stringify({ approved: false, reason: rejectReason.trim() }),
      });
      await openDetail(selected.id);
      setRejectMode(false);
      loadKpis();
      loadDocs(page);
    } catch (e) {
      alert(`Error: ${e instanceof Error ? e.message : 'No se pudo rechazar'}`);
    } finally { setActing(false); }
  };

  const handleConvert = async () => {
    if (!selected) return;
    setActing(true);
    try {
      const res = await apiFetch<{ invoiceId: string; invoiceNumber: string }>(
        `ecf/received/${selected.id}/convert-to-purchase`,
        tenantId,
        { method: 'POST' },
      );
      alert(`Compra registrada: factura #${res.invoiceNumber}`);
      await openDetail(selected.id);
      loadDocs(page);
    } catch (e) {
      alert(`Error: ${e instanceof Error ? e.message : 'No se pudo convertir'}`);
    } finally { setActing(false); }
  };

  const downloadXml = () => {
    if (!selected?.xmlContent) return;
    const blob = new Blob([selected.xmlContent], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.encf}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── not configured state ────────────────────────────────────────────────

  if (config === null) return null;

  if (!config.enabled) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-4">
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-10 text-center max-w-lg w-full">
          <div className="text-4xl mb-4">📄</div>
          <h2 className="text-xl font-semibold text-indigo-900 mb-2">Activa la Facturación Electrónica</h2>
          <p className="text-indigo-700 mb-6 text-sm leading-relaxed">
            Tu empresa aún no está inscrita en e-CF (facturación electrónica de la DGII).
            Contáctanos para activarla y comenzar a recibir comprobantes de tus proveedores automáticamente.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <a
              href="tel:+18094567890"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 transition-colors"
            >
              📞 +1 (809) 456-7890
            </a>
            <a
              href="mailto:soporte@automatos.app?subject=Solicitud%20de%20inscripci%C3%B3n%20e-CF"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-indigo-300 text-indigo-700 font-medium hover:bg-indigo-100 transition-colors"
            >
              ✉ Enviar correo
            </a>
          </div>
          <p className="mt-5 text-xs text-indigo-400">Automatos Tech · soporte@automatos.app</p>
        </div>
      </div>
    );
  }

  // ─── enrolled panel ──────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <SectionHeader title="Recepción de Comprobantes e-CF" description="Comprobantes fiscales electrónicos recibidos de tus proveedores" />

      {/* KPIs */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <SoftCard className="p-4">
            <p className="text-xs text-slate-500 mb-1">Pendientes de decisión</p>
            <p className="text-2xl font-bold text-amber-600">{kpis.pending}</p>
          </SoftCard>
          <SoftCard className="p-4">
            <p className="text-xs text-slate-500 mb-1">Aprobados del mes</p>
            <p className="text-2xl font-bold text-emerald-600">{kpis.approvedThisMonth}</p>
          </SoftCard>
          <SoftCard className="p-4">
            <p className="text-xs text-slate-500 mb-1">Rechazados del mes</p>
            <p className="text-2xl font-bold text-rose-600">{kpis.rejectedThisMonth}</p>
          </SoftCard>
          <SoftCard className="p-4">
            <p className="text-xs text-slate-500 mb-1">ITBIS acreditable del mes</p>
            <p className="text-2xl font-bold text-indigo-600">
              <Money value={kpis.itbisAcreditable} />
            </p>
          </SoftCard>
        </div>
      )}

      {/* Toolbar */}
      <SoftCard className="p-4">
        <form onSubmit={handleSearch} className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-48">
            <Field label="Buscar">
              <input
                className={inputClass}
                placeholder="RNC, proveedor, e-NCF..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </Field>
          </div>
          <div>
            <Field label="Desde">
              <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
          </div>
          <div>
            <Field label="Hasta">
              <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
          <div>
            <Field label="Estado">
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ALL">Todos</option>
                <option value="PENDING">Pendiente</option>
                <option value="APPROVED">Aprobado</option>
                <option value="REJECTED">Rechazado</option>
              </select>
            </Field>
          </div>
          <Button type="submit" variant="secondary">Buscar</Button>
          <Button type="button" variant="secondary" onClick={handleSync} disabled={syncing}>
            {syncing ? 'Sincronizando...' : '↻ Sincronizar'}
          </Button>
          <label className="cursor-pointer">
            <span className="inline-flex items-center px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 transition-colors">
              ⬆ Cargar XML
            </span>
            <input ref={xmlInputRef} type="file" accept=".xml" className="hidden" onChange={handleXmlUpload} />
          </label>
        </form>
      </SoftCard>

      {/* Table */}
      {docs.length === 0 ? (
        <EmptyState title="Sin comprobantes" hint="Usa 'Sincronizar' para traer documentos de Pronesoft o carga un XML manualmente." />
      ) : (
        <SoftCard className="overflow-hidden p-0">
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Tipo</th>
                <th className={thClass}>e-NCF</th>
                <th className={thClass}>Proveedor</th>
                <th className={thClass}>RNC</th>
                <th className={thClass}>Fecha</th>
                <th className={thNum}>Total</th>
                <th className={thNum}>ITBIS</th>
                <th className={thClass}>Estado DGII</th>
                <th className={thClass}>Aprobación</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => (
                <tr
                  key={doc.id}
                  className={`${trClass} cursor-pointer`}
                  onClick={() => openDetail(doc.id)}
                >
                  <td className={tdClass}>
                    <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">{doc.tipoEcf}</span>
                  </td>
                  <td className={`${tdClass} font-mono text-xs`}>{doc.encf.slice(0, 20)}...</td>
                  <td className={tdClass}>{doc.senderName ?? '—'}</td>
                  <td className={`${tdClass} font-mono text-xs`}>{doc.senderRnc}</td>
                  <td className={tdClass}>{fmt(doc.issueDate)}</td>
                  <td className={tdNum}><Money value={Number(doc.totalAmount)} /></td>
                  <td className={tdNum}><Money value={Number(doc.totalItbis)} /></td>
                  <td className={tdClass}>
                    {doc.dgiiStatus ? (
                      <Pill tone={DGII_TONE[doc.dgiiStatus] ?? 'slate'}>{doc.dgiiStatus}</Pill>
                    ) : <span className="text-slate-400 text-xs">—</span>}
                  </td>
                  <td className={tdClass}>
                    <Pill tone={COM_TONE[doc.commercialStatus] ?? 'slate'}>
                      {COM_LABEL[doc.commercialStatus] ?? doc.commercialStatus}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          {total > 50 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-sm text-slate-500">
              <span>Mostrando {docs.length} de {total}</span>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={page === 1} onClick={() => { setPage(page - 1); loadDocs(page - 1); }}>‹ Anterior</Button>
                <Button variant="ghost" disabled={page * 50 >= total} onClick={() => { setPage(page + 1); loadDocs(page + 1); }}>Siguiente ›</Button>
              </div>
            </div>
          )}
        </SoftCard>
      )}

      {/* Detail Drawer */}
      {selected && (
        <>
          <div className="fixed inset-0 bg-black/30 z-40" onClick={() => setSelected(null)} />
          <div className="fixed right-0 top-0 h-full w-full max-w-[600px] bg-white shadow-2xl z-50 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">{selected.tipoEcf}</span>
                  <Pill tone={COM_TONE[selected.commercialStatus] ?? 'slate'}>
                    {COM_LABEL[selected.commercialStatus] ?? selected.commercialStatus}
                  </Pill>
                  {selected.convertedAt && <Pill tone="indigo">Registrado</Pill>}
                </div>
                <p className="font-mono text-sm text-slate-700 break-all">{selected.encf}</p>
              </div>
              <button
                className="text-slate-400 hover:text-slate-700 text-xl leading-none ml-4"
                onClick={() => setSelected(null)}
              >×</button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Info grid */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Emisor</p>
                  <p className="font-medium">{selected.senderName ?? '—'}</p>
                  <p className="font-mono text-xs text-slate-500">{selected.senderRnc}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Receptor (RNC)</p>
                  <p className="font-mono text-sm">{selected.receiverRnc ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Fecha emisión</p>
                  <p>{fmt(selected.issueDate)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Recibido</p>
                  <p>{fmt(selected.receivedAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Fuente</p>
                  <p>{SOURCE_LABEL[selected.source] ?? selected.source}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Moneda</p>
                  <p>{selected.currency}</p>
                </div>
                {selected.codigoSeguridad && (
                  <div className="col-span-2">
                    <p className="text-xs text-slate-400 mb-0.5">Código de Seguridad</p>
                    <p className="font-mono text-xs">{selected.codigoSeguridad}</p>
                  </div>
                )}
              </div>

              {/* Totals */}
              <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Subtotal</span>
                  <Money value={Number(selected.totalAmount) - Number(selected.totalItbis)} />
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">ITBIS</span>
                  <Money value={Number(selected.totalItbis)} />
                </div>
                <div className="flex justify-between font-semibold border-t border-slate-200 pt-2">
                  <span>Total</span>
                  <Money value={Number(selected.totalAmount)} className="text-lg" />
                </div>
              </div>

              {/* XML Preview */}
              {selected.xmlContent && (
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1">Vista previa XML</p>
                  <pre className="text-xs bg-slate-50 rounded-lg p-3 overflow-x-auto max-h-32 text-slate-600">
                    {selected.xmlContent.slice(0, 500)}{selected.xmlContent.length > 500 ? '\n...' : ''}
                  </pre>
                </div>
              )}

              {/* Rejection reason */}
              {selected.commercialStatus === 'REJECTED' && selected.commercialReason && (
                <div className="rounded-lg bg-rose-50 border border-rose-100 p-3">
                  <p className="text-xs font-medium text-rose-700 mb-1">Motivo de rechazo</p>
                  <p className="text-sm text-rose-800">{selected.commercialReason}</p>
                </div>
              )}

              {/* Reject form */}
              {rejectMode && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 space-y-3">
                  <p className="text-sm font-medium text-rose-800">Motivo del rechazo *</p>
                  <textarea
                    className={`${inputClass} resize-none`}
                    rows={3}
                    placeholder="Describe el motivo del rechazo comercial..."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => { setRejectMode(false); setRejectReason(''); }}>
                      Cancelar
                    </Button>
                    <Button
                      variant="danger"
                      onClick={handleReject}
                      disabled={acting || !rejectReason.trim()}
                    >
                      {acting ? 'Rechazando...' : 'Confirmar rechazo'}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="border-t border-slate-100 p-4 flex flex-wrap gap-2">
              {selected.xmlContent && (
                <Button variant="secondary" onClick={downloadXml}>⬇ Descargar XML</Button>
              )}
              {selected.commercialStatus === 'PENDING' && !rejectMode && (
                <>
                  <Button variant="primary" onClick={handleApprove} disabled={acting}>
                    {acting ? '...' : '✓ Aprobar'}
                  </Button>
                  <Button variant="danger" onClick={() => setRejectMode(true)}>✗ Rechazar</Button>
                </>
              )}
              {!selected.convertedAt && selected.commercialStatus === 'APPROVED' && (
                <Button variant="secondary" onClick={handleConvert} disabled={acting}>
                  {acting ? 'Registrando...' : '📋 Registrar como Compra'}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
