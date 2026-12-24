import { untrack } from 'svelte';
import { TableHandler, type Field, type Row, type SortBuilder } from '@vincjo/datatables';

export const PAGE_SIZES = [10, 25, 50, 100] as const;

export interface TableState {
  page: number;
  rowsPerPage: number;
  sort: { name: string; direction: 'asc' | 'desc' } | null;
}

interface Sorter {
  builder: SortBuilder<any>;
  name: string;
}

// Numeric collation keeps account codes like 1101 / 1101.10 / 12 in ledger order.
const COLLATION = { locales: 'id-ID', options: { numeric: true, sensitivity: 'base' } } as const;
const sorters = new WeakMap<TableHandler<any>, Map<string, Sorter>>();
const pending = new WeakMap<TableHandler<any>, TableState>();
const sources = new WeakMap<TableHandler<any>, () => Row[]>();

/**
 * Must be called during component init. The page's own state stays the single
 * source of truth: rows re-sync on every change while the current page and
 * sort survive a refresh (the library resets to page 1 whenever a sort reapplies).
 */
export function useDataTable<T extends Row>(
  source: () => T[],
  { rowsPerPage = 50 }: { rowsPerPage?: number } = {},
): TableHandler<T> {
  const table = new TableHandler<T>(source(), { rowsPerPage });
  sources.set(table, source);
  $effect(() => {
    const rows = source();
    untrack(() => {
      const page = pending.get(table)?.page ?? table.currentPage;
      table.setRows(rows);
      const saved = pending.get(table);
      if (saved && rows.length) {
        pending.delete(table);
        applySort(table, saved.sort);
      }
      table.currentPage = Math.min(Math.max(1, page), Math.max(1, table.pageCount));
    });
  });
  return table;
}

/** Iteration only: reports and line editors keep source order, no paging. */
export function useStaticTable<T extends Row>(source: () => T[]): TableHandler<T> {
  return useDataTable(source, { rowsPerPage: 0 });
}

export function sorterFor<T extends Row>(table: TableHandler<T>, name: string, field: Field<T>) {
  let byName = sorters.get(table);
  if (!byName) sorters.set(table, (byName = new Map()));
  let sorter = byName.get(name);
  if (!sorter) {
    // Builders carry $derived state; a root keeps it alive across header remounts
    // (a builder owned by the first <SortTh> goes inert once that header unmounts).
    let builder!: SortBuilder<T>;
    $effect.root(() => {
      builder = table.createSort(field, COLLATION as never);
    });
    sorter = { name, builder };
    byName.set(name, sorter);
  }
  return sorter.builder;
}

/** Back to the order the page supplied, on page 1; the library's own clear keeps the last sort's rows. */
export function resetSort(table: TableHandler<any>) {
  table.clearSort();
  table.setRows(sources.get(table)?.() ?? []);
  table.setPage(1);
}

export function tableState(table: TableHandler<any>): TableState {
  const active = [...(sorters.get(table)?.values() ?? [])].find((s) => s.builder.isActive);
  return {
    page: table.currentPage,
    rowsPerPage: table.rowsPerPage,
    sort: active ? { name: active.name, direction: active.builder.direction ?? 'asc' } : null,
  };
}

/** Applied on the next non-empty row sync, so it works before the data has loaded. */
export function restoreTableState(table: TableHandler<any>, saved: TableState | undefined) {
  if (!saved) return;
  if (saved.rowsPerPage) table.rowsPerPage = saved.rowsPerPage;
  pending.set(table, saved);
}

function applySort(table: TableHandler<any>, sort: TableState['sort']) {
  if (!sort) return;
  sorters.get(table)?.get(sort.name)?.builder[sort.direction]();
}

/** What the pager needs; satisfied by both the client and the server TableHandler. */
export interface PagedTable {
  rowsPerPage: number;
  currentPage: number;
  pageCount: number;
  pagesWithEllipsis: readonly (number | null)[];
  setRowsPerPage(value: number): void;
  setPage(value: number | 'previous' | 'next' | 'last'): void;
}
