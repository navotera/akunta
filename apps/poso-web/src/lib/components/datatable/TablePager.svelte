<script lang="ts">
  import { PAGE_SIZES, type PagedTable } from './table.svelte';

  let {
    table,
    label = 'Navigasi halaman'
  }: { table: PagedTable; label?: string } = $props();
</script>

<nav
  class="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm"
  aria-label={label}
>
  <label class="flex items-center gap-2 text-muted">
    Per Page
    <select
      class="rounded-poso border border-line bg-white px-2 py-1.5 text-ink"
      value={String(table.rowsPerPage)}
      onchange={(event) =>
        table.setRowsPerPage(Number(event.currentTarget.value))}
    >
      {#each PAGE_SIZES as size}
        <option value={String(size)}>{size}</option>
      {/each}
    </select>
  </label>
  {#if table.pageCount > 1}
    <div class="flex items-center gap-3">
      <span class="text-muted"
        >Halaman {table.currentPage} dari {table.pageCount}</span
      >
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="rounded-poso border border-line px-3 py-1.5 text-muted hover:bg-soft disabled:cursor-not-allowed disabled:opacity-40"
          onclick={() => table.setPage('previous')}
          disabled={table.currentPage === 1}
        >
          Sebelumnya
        </button>
        {#each table.pagesWithEllipsis as page}
          {#if page === null}
            <span class="px-2 text-muted">…</span>
          {:else}
            <button
              type="button"
              class="rounded-poso px-3 py-1.5 {table.currentPage === page
                ? 'bg-blue text-white'
                : 'text-muted hover:bg-soft'}"
              aria-current={table.currentPage === page ? 'page' : undefined}
              onclick={() => table.setPage(page)}
            >
              {page}
            </button>
          {/if}
        {/each}
        <button
          type="button"
          class="rounded-poso border border-line px-3 py-1.5 text-muted hover:bg-soft disabled:cursor-not-allowed disabled:opacity-40"
          onclick={() => table.setPage('next')}
          disabled={table.currentPage === table.pageCount}
        >
          Berikutnya
        </button>
      </div>
    </div>
  {/if}
</nav>
