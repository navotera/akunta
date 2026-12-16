<script lang="ts">
  import { untrack } from 'svelte';
  import type { TableHandlerInterface } from '@vincjo/datatables';

  let { table }: { table: TableHandlerInterface<any> } = $props();
  const search = untrack(() => table.createSearch());
</script>

<input
  type="search"
  class="field h-10 sm:w-64"
  placeholder="Cari di tabel…"
  aria-label="Cari di tabel"
  bind:value={search.value}
  oninput={() => search.set()}
/>
