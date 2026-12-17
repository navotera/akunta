<script lang="ts">
  import type { TableHandler } from '@vincjo/datatables';

  let {
    tables,
    query,
    unit = 'akun',
  }: { tables: TableHandler<any>[]; query: string; unit?: string } = $props();

  const matches = $derived(tables.reduce((sum, t) => sum + t.allRows.length, 0));
</script>

{#if query.trim()}
  <p class="border-b border-border-soft bg-page-bg px-4 py-2 text-xs text-text-muted" role="status">
    Filter “{query.trim()}”: {matches}
    {unit} cocok. Total dan subtotal tetap dihitung dari semua {unit}.
  </p>
{/if}
