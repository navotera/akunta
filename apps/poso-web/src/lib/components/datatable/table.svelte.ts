import { untrack } from 'svelte';
import {
  TableHandler,
  type Field,
  type Row,
  type SortBuilder
} from '@vincjo/datatables';

export const PAGE_SIZES = [10, 25, 50, 100] as const;

const COLLATION = {
  locales: 'id-ID',
  options: { numeric: true, sensitivity: 'base' }
} as const;
const sorters = new WeakMap<TableHandler<any>, Map<string, SortBuilder<any>>>();

export function useDataTable<T extends Row>(
  source: () => T[],
  rowsPerPage = 50
): TableHandler<T> {
  const table = new TableHandler<T>(source(), { rowsPerPage });
  $effect(() => {
    const rows = source();
    untrack(() => {
      const page = table.currentPage;
      table.setRows(rows);
      table.currentPage = Math.min(page, Math.max(1, table.pageCount));
    });
  });
  return table;
}

export function useStaticTable<T extends Row>(
  source: () => T[]
): TableHandler<T> {
  return useDataTable(source, 0);
}

export function sorterFor<T extends Row>(
  table: TableHandler<T>,
  name: string,
  field: Field<T>
) {
  let byName = sorters.get(table);
  if (!byName) sorters.set(table, (byName = new Map()));
  const cached = byName.get(name);
  if (cached) return cached;

  let builder!: SortBuilder<T>;
  $effect.root(() => {
    builder = table.createSort(field, COLLATION);
  });
  byName.set(name, builder);
  return builder;
}

export type PagedTable = Pick<
  TableHandler,
  | 'rowsPerPage'
  | 'currentPage'
  | 'pageCount'
  | 'pagesWithEllipsis'
  | 'setRowsPerPage'
  | 'setPage'
>;
