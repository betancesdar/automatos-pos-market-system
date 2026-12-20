'use client';

import { useState, useRef } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { AdminShell } from '../../../components/admin/AdminShell';
import { apiUpload } from '../../../lib/api';

type MigrationType = 'products' | 'customers';
type Step = 'select' | 'preview' | 'importing' | 'done';

interface FieldMapping { dbfField: string; targetField: string | null }

interface PreviewResult {
  type: MigrationType;
  totalRecords: number;
  fields: string[];
  mapping: FieldMapping[];
  sample: Record<string, string | number | boolean | null>[];
}

interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

const PRODUCTS_TARGETS = [
  { value: 'name', label: 'Nombre' },
  { value: 'sku', label: 'SKU / Código' },
  { value: 'brand', label: 'Marca' },
  { value: 'barcode', label: 'Código de barras' },
  { value: 'price', label: 'Precio de venta' },
  { value: 'cost', label: 'Costo' },
  { value: 'stock', label: 'Stock actual' },
  { value: 'quantityMin', label: 'Stock mínimo' },
  { value: 'quantityMax', label: 'Stock máximo' },
  { value: 'category', label: 'Categoría' },
  { value: 'zone', label: 'Zona/Ubicación' },
  { value: 'uom', label: 'Unidad de medida' },
  { value: 'applyItbis', label: 'Aplica ITBIS (S/N)' },
  { value: 'createdAt', label: 'Fecha de entrada' },
];

const CUSTOMERS_TARGETS = [
  { value: 'name', label: 'Nombre' },
  { value: 'docNumber', label: 'Cédula / RNC' },
  { value: 'phone', label: 'Teléfono' },
  { value: 'address', label: 'Dirección' },
  { value: 'creditLimit', label: 'Límite de crédito' },
  { value: 'balance', label: 'Balance pendiente' },
];

export default function MigrationPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';

  const [migrationType, setMigrationType] = useState<MigrationType>('products');
  const [step, setStep] = useState<Step>('select');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [mapping, setMapping] = useState<FieldMapping[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const targets = migrationType === 'products' ? PRODUCTS_TARGETS : CUSTOMERS_TARGETS;

  const handleFileSelect = async (file: File) => {
    setSelectedFile(file);
    setError('');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiUpload<PreviewResult>(`/migration/preview/${migrationType}`, tenantId, fd);
      setPreview(data);
      setMapping(data.mapping);
      setStep('preview');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al leer el archivo');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setStep('importing');
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mapping', JSON.stringify(mapping));
      const data = await apiUpload<ImportResult>(`/migration/import/${migrationType}`, tenantId, fd);
      setResult(data);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error durante la importación');
      setStep('preview');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setStep('select');
    setPreview(null);
    setMapping([]);
    setResult(null);
    setError('');
    setSelectedFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <AdminShell title="Migración desde FoxPro" subtitle="Importa productos y clientes desde archivos .DBF del sistema anterior">
      <div className="max-w-4xl space-y-6">

        {/* Type selector */}
        {step === 'select' && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="mb-4 text-base font-bold text-slate-900">¿Qué deseas importar?</h3>
            <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-2">
              {(['products', 'customers'] as MigrationType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setMigrationType(t)}
                  className={`flex flex-col items-center gap-2 rounded-xl border-2 p-5 text-sm font-semibold transition-all ${
                    migrationType === t
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span className="text-3xl">{t === 'products' ? '📦' : '👥'}</span>
                  <span>{t === 'products' ? 'Productos (INV_PRODUCTOS.DBF)' : 'Clientes (CXC_CLIENTES.DBF)'}</span>
                </button>
              ))}
            </div>

            <div
              className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-10 text-center transition hover:border-indigo-400 hover:bg-indigo-50"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFileSelect(f); }}
            >
              <span className="text-4xl">📂</span>
              <p className="text-sm font-medium text-slate-700">Haz clic o arrastra el archivo <code className="rounded bg-slate-200 px-1 text-xs">.DBF</code> aquí</p>
              <p className="text-xs text-slate-500">Máximo 50 MB · Solo archivos .DBF de Visual FoxPro</p>
              <input
                ref={fileRef}
                type="file"
                accept=".dbf,.DBF"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }}
              />
            </div>

            {busy && (
              <div className="mt-4 flex items-center gap-2 text-sm text-slate-600">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
                Analizando archivo…
              </div>
            )}
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          </div>
        )}

        {/* Preview & mapping */}
        {step === 'preview' && preview && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Vista previa y mapeo de columnas</h3>
                  <p className="text-sm text-slate-500">
                    <strong>{preview.totalRecords.toLocaleString('es-DO')}</strong> registros encontrados ·
                    El sistema detectó el mapeo automáticamente. Revisa y ajusta si es necesario.
                  </p>
                </div>
                <button onClick={reset} className="text-xs text-slate-400 hover:text-slate-600">← Cambiar archivo</button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100">
                      <th className="pb-2 pr-4 text-left text-xs font-semibold text-slate-500 uppercase">Campo DBF</th>
                      <th className="pb-2 text-left text-xs font-semibold text-slate-500 uppercase">Mapea a campo de Automatos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {mapping.map((m, i) => (
                      <tr key={m.dbfField} className="hover:bg-slate-50">
                        <td className="py-2 pr-4 font-mono text-xs text-slate-600">{m.dbfField}</td>
                        <td className="py-1.5">
                          <select
                            value={m.targetField ?? ''}
                            onChange={(e) => setMapping((prev) => prev.map((x, j) => j === i ? { ...x, targetField: e.target.value || null } : x))}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none"
                          >
                            <option value="">— Ignorar —</option>
                            {targets.map((t) => (
                              <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Sample data */}
            {preview.sample.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="mb-3 text-sm font-bold text-slate-900">Muestra (primeras {preview.sample.length} filas)</h3>
                <div className="overflow-x-auto text-xs">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-slate-100">
                        {preview.fields.slice(0, 12).map((f) => (
                          <th key={f} className="pb-1.5 pr-3 text-left font-semibold text-slate-500">{f}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {preview.sample.slice(0, 5).map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          {preview.fields.slice(0, 12).map((f) => (
                            <td key={f} className="py-1.5 pr-3 font-mono text-slate-600 max-w-[120px] truncate">
                              {String(row[f] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.fields.length > 12 && (
                    <p className="mt-2 text-slate-400">… y {preview.fields.length - 12} columnas más</p>
                  )}
                </div>
              </div>
            )}

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex gap-3">
              <button
                onClick={handleImport}
                disabled={busy}
                className="rounded-lg bg-indigo-600 px-6 py-2.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {busy ? 'Importando…' : `Importar ${preview.totalRecords.toLocaleString('es-DO')} registros`}
              </button>
              <button onClick={reset} className="rounded-lg border border-slate-300 px-6 py-2.5 text-sm text-slate-600 hover:bg-slate-50">
                Cancelar
              </button>
            </div>
          </>
        )}

        {/* Importing progress */}
        {step === 'importing' && (
          <div className="rounded-xl border border-slate-200 bg-white p-10 shadow-sm text-center">
            <div className="mb-4 inline-block h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
            <p className="text-sm font-semibold text-slate-700">Importando registros…</p>
            <p className="text-xs text-slate-500">Este proceso puede tomar varios minutos dependiendo del tamaño del archivo.</p>
          </div>
        )}

        {/* Result */}
        {step === 'done' && result && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm">
            <h3 className="mb-4 text-base font-bold text-emerald-800">¡Importación completada!</h3>
            <div className="grid grid-cols-3 gap-4 mb-4">
              <div className="rounded-lg bg-white border border-emerald-100 p-4 text-center">
                <div className="text-2xl font-bold text-emerald-600">{result.created.toLocaleString('es-DO')}</div>
                <div className="text-xs text-slate-500 mt-1">Creados</div>
              </div>
              <div className="rounded-lg bg-white border border-blue-100 p-4 text-center">
                <div className="text-2xl font-bold text-blue-600">{result.updated.toLocaleString('es-DO')}</div>
                <div className="text-xs text-slate-500 mt-1">Actualizados</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-100 p-4 text-center">
                <div className="text-2xl font-bold text-slate-500">{result.skipped.toLocaleString('es-DO')}</div>
                <div className="text-xs text-slate-500 mt-1">Omitidos (sin nombre)</div>
              </div>
            </div>
            {result.errors.length > 0 && (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="mb-2 text-xs font-semibold text-amber-700">Errores ({result.errors.length}):</p>
                <ul className="space-y-0.5 text-xs text-amber-700 font-mono max-h-32 overflow-y-auto">
                  {result.errors.map((e, i) => <li key={i}>• {e}</li>)}
                </ul>
              </div>
            )}
            <button onClick={reset} className="rounded-lg bg-indigo-600 px-6 py-2.5 font-semibold text-white hover:bg-indigo-500">
              Importar otro archivo
            </button>
          </div>
        )}

      </div>
    </AdminShell>
  );
}
