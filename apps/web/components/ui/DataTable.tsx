'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { TableShell, thClass, tdClass, trClass, theadClass } from './Table';
import { EmptyState } from './primitives';

export interface Column<T> {
  key: string;
  header: string;
  /** Alinea a la derecha (números). */
  align?: 'left' | 'right';
  /** Permite ordenar por esta columna (orden del lado del cliente). */
  sortable?: boolean;
  /** Valor para ordenar/buscar; por defecto row[key]. */
  value?: (row: T) => string | number;
  /** Render de la celda. */
  render?: (row: T) => ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  /** Texto para la caja de búsqueda integrada (si se omite, no hay búsqueda). */
  searchPlaceholder?: string;
  /** Campos extra a considerar en la búsqueda además de las columnas. */
  searchKeys?: (row: T) => string;
  /** Acciones por fila (editar, menú…). */
  rowActions?: (row: T) => ReactNode;
  /** Selección por checkbox. */
  selectable?: boolean;
  selectedIds?: string[];
  onSelectedChange?: (ids: string[]) => void;
  onRowClick?: (row: T) => void;
  pageSize?: number;
  /** Nombre de lo que se lista para el pie ("contactos", "productos"…). */
  noun?: string;
  /** Barra de herramientas extra (ej. botón Filtrar). */
  toolbar?: ReactNode;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyHint?: string;
  loading?: boolean;
}

export function DataTable<T>({
  columns, rows, getRowId, searchPlaceholder, searchKeys, rowActions,
  selectable, selectedIds = [], onSelectedChange, onRowClick,
  pageSize: initialPageSize = 10, noun = 'registros', toolbar,
  emptyIcon = '📭', emptyTitle = 'Sin registros', emptyHint, loading,
}: DataTableProps<T>) {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const colValue = (row: T, col: Column<T>): string | number => {
    if (col.value) return col.value(row);
    const v = (row as Record<string, unknown>)[col.key];
    return typeof v === 'number' ? v : String(v ?? '');
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((r) => {
      const hay = columns.map((c) => String(colValue(r, c))).join(' ') + ' ' + (searchKeys ? searchKeys(r) : '');
      return hay.toLowerCase().includes(term);
    });
  }, [rows, search, columns, searchKeys]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return filtered;
    const arr = [...filtered].sort((a, b) => {
      const va = colValue(a, col), vb = colValue(b, col);
      if (typeof va === 'number' && typeof vb === 'number') return va - vb;
      return String(va).localeCompare(String(vb), 'es', { numeric: true });
    });
    return sortDir === 'asc' ? arr : arr.reverse();
  }, [filtered, sortKey, sortDir, columns]);

  const total = sorted.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  const toggleSort = (col: Column<T>) => {
    if (!col.sortable) return;
    if (sortKey === col.key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(col.key); setSortDir('asc'); }
  };

  const allOnPageSelected = pageRows.length > 0 && pageRows.every((r) => selectedIds.includes(getRowId(r)));
  const toggleAll = () => {
    if (!onSelectedChange) return;
    const ids = pageRows.map(getRowId);
    onSelectedChange(allOnPageSelected ? selectedIds.filter((id) => !ids.includes(id)) : [...new Set([...selectedIds, ...ids])]);
  };
  const toggleOne = (id: string) => {
    if (!onSelectedChange) return;
    onSelectedChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  };

  const colCount = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);

  return (
    <div className="space-y-3">
      {(searchPlaceholder || toolbar) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchPlaceholder && (
            <div className="relative min-w-56 flex-1">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">🔍</span>
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder={searchPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none transition-colors focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50"
              />
            </div>
          )}
          {toolbar}
        </div>
      )}

      <TableShell>
        <thead className={theadClass}>
          <tr>
            {selectable && (
              <th className={`${thClass} w-10`}>
                <input type="checkbox" checked={allOnPageSelected} onChange={toggleAll} className="rounded border-slate-300" />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} className={`${c.align === 'right' ? `${thClass} text-right` : thClass} ${c.sortable ? 'cursor-pointer select-none hover:text-slate-600' : ''}`} onClick={() => toggleSort(c)}>
                <span className="inline-flex items-center gap-1">
                  {c.header}
                  {c.sortable && sortKey === c.key && <span className="text-indigo-500">{sortDir === 'asc' ? '↑' : '↓'}</span>}
                </span>
              </th>
            ))}
            {rowActions && <th className={`${thClass} w-24 text-right`}>Acciones</th>}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={colCount} className="px-5 py-14 text-center text-slate-400">Cargando…</td></tr>
          ) : pageRows.length === 0 ? (
            <tr><td colSpan={colCount} className="px-5 py-4"><EmptyState icon={emptyIcon} title={emptyTitle} hint={emptyHint} /></td></tr>
          ) : pageRows.map((row) => {
            const id = getRowId(row);
            return (
              <tr key={id} className={`${trClass} ${onRowClick ? 'cursor-pointer' : ''}`} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                {selectable && (
                  <td className={tdClass} onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(id)} onChange={() => toggleOne(id)} className="rounded border-slate-300" />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.key} className={`${c.align === 'right' ? `${tdClass} text-right tabular-nums` : tdClass} ${c.className ?? ''}`}>
                    {c.render ? c.render(row) : String(colValue(row, c) ?? '')}
                  </td>
                ))}
                {rowActions && <td className={`${tdClass} text-right`} onClick={(e) => e.stopPropagation()}>{rowActions(row)}</td>}
              </tr>
            );
          })}
        </tbody>
      </TableShell>

      {/* Pie de paginación (estilo Alegra) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-500">
        <div className="flex items-center gap-1.5">
          <span>Página</span>
          <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700">{safePage}</span>
          <span>de {pages}</span>
          <button disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-1 disabled:opacity-40 hover:bg-slate-50">‹</button>
          <button disabled={safePage >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} className="rounded-lg border border-slate-200 bg-white px-2 py-1 disabled:opacity-40 hover:bg-slate-50">›</button>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5">
            Por página
            <select value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value)); setPage(1); }} className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700">
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span className="tabular-nums">{total === 0 ? '0' : `${start + 1}-${Math.min(start + pageSize, total)}`} de {total} {noun}</span>
        </div>
      </div>
    </div>
  );
}
