<script lang="ts">
  import type { BalanceSheetData, BalanceSheetSection } from '$lib/api/reporting.js';
  import { fmtAmount } from '$lib/stores/report-display.svelte.js';
  import { sourceFromName } from './sourceFromName.js';
  import {
    diffAmount,
    formatPercent,
    mergeBalanceRows,
    percentChange,
    percentToneClass,
  } from './report-merge.js';

  interface Props {
    report: BalanceSheetData;
    fiscal?: BalanceSheetData;
    primaryBook?: 'internal' | 'fiscal';
    /** Same book, earlier period: adds previous, percent and difference columns. */
    previous?: BalanceSheetData;
    currentLabel?: string;
    previousLabel?: string;
  }

  let {
    report,
    fiscal,
    primaryBook = 'internal',
    previous,
    currentLabel = 'Periode ini',
    previousLabel = 'Sebelumnya',
  }: Props = $props();

  // Fiscal and previous-period views both bring a second set of figures to merge by account.
  const second = $derived(fiscal ?? previous);
  const columnCount = $derived(previous ? 5 : fiscal ? 4 : 3);

  const internHeader = 'bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] text-[#166534]';
  const fiscalHeader = 'bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] text-[#854d0e]';

  function total(section: BalanceSheetSection | undefined) {
    return section?.total ?? '0.00';
  }

  const liabilitiesAndEquity = (data: BalanceSheetData | undefined) =>
    (Number(data?.liabilities.total) + Number(data?.equity.total)).toFixed(2);
</script>

<!-- Header cells for the figure columns. With a previous period the order is:
     previous | current (green) | % | difference. -->
{#snippet headCells()}
  {#if previous}
    <th class="px-3 py-2 text-center font-semibold">{previousLabel}</th>
  {/if}
  <th
    class="px-3 py-2 text-center font-semibold {primaryBook === 'fiscal' && !previous
      ? fiscalHeader
      : internHeader}"
    >{previous ? currentLabel : primaryBook === 'fiscal' ? 'Fiskal' : 'Intern'}</th
  >
  {#if fiscal}
    <th class="px-3 py-2 text-center font-semibold {fiscalHeader}">Fiskal</th>
  {/if}
  {#if previous}
    <th class="px-3 py-2 text-center font-semibold">Selisih</th>
  {/if}
{/snippet}

<!-- Figure cells of one row. `other` is the Fiskal value or the previous-period value. -->
{#snippet valueCells(current: string, other: string, pad: string, weight: string)}
  {@const pct = previous ? percentChange(current, other) : null}
  {#if previous}
    <td class="{pad} text-right font-mono tabnum text-text-muted/80 {weight}">{fmtAmount(other)}</td
    >
  {/if}
  <td class="{pad} text-right font-mono tabnum {weight}">{fmtAmount(current)}</td>
  {#if fiscal}
    <td class="{pad} text-right font-mono tabnum {weight}">{fmtAmount(other)}</td>
  {/if}
  {#if previous}
    <td class="{pad} text-right font-mono tabnum {weight}"
      >{fmtAmount(diffAmount(current, other))}{#if pct !== null}
        <span class="ml-1.5 text-[0.85em] font-normal {percentToneClass(pct)}"
          >({formatPercent(pct)})</span
        >{/if}</td
    >
  {/if}
{/snippet}

<section class="min-w-0 rounded-md border border-border-soft bg-card-bg">
  <header
    class="flex flex-wrap items-center justify-between gap-2 border-b border-border-soft bg-page-bg px-3 py-2 text-xs font-bold uppercase tracking-wider text-text-muted"
  >
    <span>Neraca</span>
  </header>
  <!-- With a comparison each side needs five columns, so the two halves stack instead. -->
  <div class="grid grid-cols-1 gap-5 p-5 {previous ? '' : 'xl:grid-cols-2'}">
    <section class="min-w-0 overflow-hidden rounded-md border border-border-soft">
      <header
        class="bg-page-bg px-3 py-2 text-xs font-bold uppercase tracking-wider text-text-muted"
      >
        Aset
      </header>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[38rem] text-sm">
          <thead class="border-t border-border-soft bg-page-bg/60 text-xs text-text-muted">
            <tr>
              <th class="w-20 px-3 py-2 text-left font-semibold">Kode</th>
              <th class="px-3 py-2 text-left font-semibold">Nama Akun</th>
              {@render headCells()}
            </tr>
          </thead>
          <tbody>
            {#each mergeBalanceRows(report.assets, second?.assets) as row (row.id)}
              <tr class="border-t border-border-soft">
                <td class="w-20 px-3 py-2 font-mono">{row.code}</td>
                <td class="px-3 py-2">
                  <span>{row.name}</span>
                  <span class="ak-source-pill ml-2">{sourceFromName(row.name)}</span>
                </td>
                {@render valueCells(row.internalBalance, row.fiscalBalance, 'px-3 py-2', '')}
              </tr>
            {/each}
            <tr class="border-t-2 border-border-default bg-page-bg">
              <td class="px-3 py-2 font-semibold" colspan="2">Total Aset</td>
              {@render valueCells(
                total(report.assets),
                total(second?.assets),
                'px-3 py-2',
                'font-bold',
              )}
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="min-w-0 overflow-hidden rounded-md border border-border-soft">
      <header
        class="bg-page-bg px-3 py-2 text-xs font-bold uppercase tracking-wider text-text-muted"
      >
        Liabilitas + Ekuitas
      </header>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[38rem] text-sm">
          <thead class="border-t border-border-soft bg-page-bg/60 text-xs text-text-muted">
            <tr>
              <th class="w-20 px-3 py-2 text-left font-semibold">Kode</th>
              <th class="px-3 py-2 text-left font-semibold">Nama Akun</th>
              {@render headCells()}
            </tr>
          </thead>
          <tbody>
            <tr class="bg-page-bg/60">
              <td colspan={columnCount} class="px-3 py-1.5 text-xs font-semibold text-text-muted"
                >Liabilitas</td
              >
            </tr>
            {#each mergeBalanceRows(report.liabilities, second?.liabilities) as row (row.id)}
              <tr class="border-t border-border-soft">
                <td class="w-20 px-3 py-2 font-mono">{row.code}</td>
                <td class="px-3 py-2">
                  <span>{row.name}</span>
                  <span class="ak-source-pill ml-2">{sourceFromName(row.name)}</span>
                </td>
                {@render valueCells(row.internalBalance, row.fiscalBalance, 'px-3 py-2', '')}
              </tr>
            {/each}
            <tr class="border-t border-border-default">
              <td class="px-3 py-1.5 font-semibold" colspan="2">Total Liabilitas</td>
              {@render valueCells(
                total(report.liabilities),
                total(second?.liabilities),
                'px-3 py-1.5',
                'font-semibold',
              )}
            </tr>

            <tr class="bg-page-bg/60">
              <td colspan={columnCount} class="px-3 py-1.5 text-xs font-semibold text-text-muted"
                >Ekuitas</td
              >
            </tr>
            {#each mergeBalanceRows(report.equity, second?.equity) as row (row.id)}
              <tr class="border-t border-border-soft">
                <td class="w-20 px-3 py-2 font-mono">{row.code}</td>
                <td class="px-3 py-2">
                  <span>{row.name}</span>
                  <span class="ak-source-pill ml-2">{sourceFromName(row.name)}</span>
                </td>
                {@render valueCells(row.internalBalance, row.fiscalBalance, 'px-3 py-2', '')}
              </tr>
            {/each}
            <tr class="border-t border-border-soft italic text-text-muted">
              <td class="w-20 px-3 py-2 font-mono">-</td>
              <td class="px-3 py-2">Laba Bersih YTD (auto)</td>
              {@render valueCells(
                report.equity.net_income_ytd ?? '0.00',
                second?.equity.net_income_ytd ?? '0.00',
                'px-3 py-2',
                '',
              )}
            </tr>
            <tr class="border-t border-border-default">
              <td class="px-3 py-1.5 font-semibold" colspan="2">Total Ekuitas</td>
              {@render valueCells(
                total(report.equity),
                total(second?.equity),
                'px-3 py-1.5',
                'font-semibold',
              )}
            </tr>
            <tr class="border-t-2 border-border-default bg-page-bg">
              <td class="px-3 py-2 font-bold" colspan="2">Total Liabilitas + Ekuitas</td>
              {@render valueCells(
                liabilitiesAndEquity(report),
                liabilitiesAndEquity(second),
                'px-3 py-2',
                'font-bold',
              )}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</section>
