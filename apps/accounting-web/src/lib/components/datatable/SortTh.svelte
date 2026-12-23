<script lang="ts" generics="T extends Record<string, any>">
  import { untrack, type Snippet } from 'svelte';
  import type { Field, TableHandler } from '@vincjo/datatables';
  import { resetSort, sorterFor } from './table.svelte';

  let {
    table,
    field,
    name = typeof field === 'string' ? field : '',
    class: className = '',
    children,
    ...rest
  }: {
    /** Several tables sort together, e.g. the sections of one report under a shared header. */
    table: TableHandler<T> | TableHandler<T>[];
    field: Field<T>;
    /** Stable key for list-return restore; required when field is a callback. */
    name?: string;
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();

  const tables = untrack(() => (Array.isArray(table) ? table : [table]));
  const sorts = untrack(() => tables.map((t) => sorterFor(t, name, field)));
  const sort = sorts[0];

  // Ascending, descending, then back to the default order.
  function toggle() {
    if (sort.direction === 'desc') return tables.forEach(resetSort);
    const direction = sort.direction === 'asc' ? 'desc' : 'asc';
    for (const s of sorts) s[direction]();
  }
</script>

<th
  class={className}
  aria-sort={sort.isActive ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
  {...rest}
>
  <button
    type="button"
    class="relative inline [text-transform:inherit] tracking-[inherit] hover:text-text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    onclick={toggle}
  >
    {@render children()}
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      aria-hidden="true"
      class="pointer-events-none absolute left-full top-1/2 ml-1 -translate-y-1/2 {sort.isActive
        ? 'opacity-100'
        : 'opacity-30'}"
    >
      <path
        d="M5 1 8 4H2z"
        fill="currentColor"
        opacity={sort.isActive && sort.direction === 'desc' ? 0.3 : 1}
      />
      <path
        d="M5 9 2 6h6z"
        fill="currentColor"
        opacity={sort.isActive && sort.direction === 'asc' ? 0.3 : 1}
      />
    </svg>
  </button>
</th>
