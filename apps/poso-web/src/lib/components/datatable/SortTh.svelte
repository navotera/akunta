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
    table: TableHandler<T>;
    field: Field<T>;
    name?: string;
    class?: string;
    children: Snippet;
    [key: string]: unknown;
  } = $props();

  const sort = untrack(() => sorterFor(table, name, field));

  // Ascending, descending, then back to the default order.
  function toggle() {
    if (sort.direction === 'desc') resetSort(table);
    else sort.set();
  }
</script>

<th
  class={className}
  aria-sort={sort.isActive
    ? sort.direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'}
  {...rest}
>
  <button
    type="button"
    class="relative inline [text-transform:inherit] tracking-[inherit] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue"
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
