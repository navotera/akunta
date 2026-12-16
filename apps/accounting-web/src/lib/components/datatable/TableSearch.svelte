<script lang="ts">
  import { untrack } from 'svelte';
  import type { TableHandlerInterface } from '@vincjo/datatables';

  let {
    table,
    placeholder = 'Cari di tabel…',
    class: className = '',
    testid,
  }: {
    table: TableHandlerInterface<any>;
    placeholder?: string;
    class?: string;
    testid?: string;
  } = $props();

  const search = untrack(() => table.createSearch());
</script>

<input
  type="search"
  class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm text-text-default placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-64 {className}"
  {placeholder}
  aria-label={placeholder}
  bind:value={search.value}
  oninput={() => search.set()}
  data-testid={testid}
/>
