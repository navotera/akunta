<script lang="ts">
  import { PAGE_SIZES, type PagedTable } from './table.svelte';

  let {
    table,
    label = 'Navigasi halaman',
    testid,
    perPage = true,
  }: { table: PagedTable; label?: string; testid?: string; perPage?: boolean } = $props();
</script>

{#if perPage || table.pageCount > 1}
  <nav
    class="flex flex-wrap items-center {perPage
      ? 'justify-between'
      : 'justify-end'} gap-3 border-t border-border-default px-4 py-3 text-sm"
    aria-label={label}
  >
    {#if perPage}
      <label class="flex items-center gap-2 text-text-muted">
        Per Page
        <select
          class="rounded-md border border-border-default bg-card-bg px-2 py-1.5 text-text-default"
          value={String(table.rowsPerPage)}
          onchange={(event) => table.setRowsPerPage(Number(event.currentTarget.value))}
          data-testid={testid}
        >
          {#each PAGE_SIZES as size}
            <option value={String(size)}>{size}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if table.pageCount > 1}
      <div class="flex items-center gap-3">
        <span class="text-text-muted">Halaman {table.currentPage} dari {table.pageCount}</span>
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="rounded-md border border-border-default px-3 py-1.5 text-text-muted hover:bg-page-bg disabled:cursor-not-allowed disabled:opacity-40"
            onclick={() => table.setPage('previous')}
            disabled={table.currentPage === 1}
          >
            Sebelumnya
          </button>
          {#each table.pagesWithEllipsis as page}
            {#if page === null}
              <span class="px-2 text-text-muted">…</span>
            {:else}
              <button
                type="button"
                class="rounded-md px-3 py-1.5 {table.currentPage === page
                  ? 'bg-primary text-white'
                  : 'text-text-muted hover:bg-page-bg'}"
                aria-current={table.currentPage === page ? 'page' : undefined}
                onclick={() => table.setPage(page)}
              >
                {page}
              </button>
            {/if}
          {/each}
          <button
            type="button"
            class="rounded-md border border-border-default px-3 py-1.5 text-text-muted hover:bg-page-bg disabled:cursor-not-allowed disabled:opacity-40"
            onclick={() => table.setPage('next')}
            disabled={table.currentPage === table.pageCount}
          >
            Berikutnya
          </button>
        </div>
      </div>
    {/if}
  </nav>
{/if}
