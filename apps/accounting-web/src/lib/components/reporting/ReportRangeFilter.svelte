<script lang="ts">
  import DateInput from '$lib/components/ui/DateInput.svelte';
  import { formatDate } from '$lib/utils/date.js';
  import type { ReportRange, ReportRangeMode } from './report-range.svelte.js';

  interface Props {
    range: ReportRange;
    /**
     * Point-in-time reports (e.g. Neraca Saldo) only need an end date: custom mode shows
     * a single "Per Tanggal" input and period mode uses the period's end date.
     */
    asOfOnly?: boolean;
    disabled?: boolean;
  }

  let { range, asOfOnly = false, disabled = false }: Props = $props();

  const modes: Array<{ value: ReportRangeMode; label: string }> = [
    { value: 'period', label: 'Periode' },
    { value: 'custom', label: 'Rentang Tanggal' },
  ];

  function periodLabel(p: { name: string; start_date: string; end_date: string }): string {
    return `${p.name} (${formatDate(p.start_date)} – ${formatDate(p.end_date)})`;
  }
</script>

<div class="text-sm">
  <span class="block font-medium mb-1">Filter</span>
  <div
    class="inline-flex items-center gap-1 rounded-full border border-border-default bg-card-bg p-1 shadow-xs"
    role="group"
    aria-label="Mode filter tanggal laporan"
  >
    {#each modes as m (m.value)}
      <button
        type="button"
        class="rounded-full px-3 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 {range.mode ===
        m.value
          ? 'bg-primary text-white'
          : 'text-text-muted hover:text-text-default'}"
        aria-pressed={range.mode === m.value}
        disabled={disabled || (m.value === 'period' && range.periods.length === 0)}
        data-testid={`report-range-mode-${m.value}`}
        onclick={() => (range.mode = m.value)}>{m.label}</button
      >
    {/each}
  </div>
</div>

{#if range.mode === 'period'}
  <label class="text-sm">
    <span class="block font-medium mb-1">Periode</span>
    <select
      class="min-w-72 rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
      value={range.periodId}
      {disabled}
      data-testid="report-period"
      onchange={(e) => (range.periodId = e.currentTarget.value)}
    >
      {#each range.periods as p (p.id)}
        <option value={p.id}>{periodLabel(p)}</option>
      {/each}
    </select>
  </label>
  {#if range.selectedPeriod}
    <p class="pb-2 text-sm text-text-muted" data-testid="report-period-range">
      {#if asOfOnly}
        Per {formatDate(range.end)}
      {:else}
        {formatDate(range.start)} s/d {formatDate(range.end)}
      {/if}
    </p>
  {/if}
{:else}
  {#if !asOfOnly}
    <label class="text-sm">
      <span class="block font-medium mb-1">Mulai</span>
      <DateInput
        value={range.customStart}
        onChange={(iso) => (range.customStart = iso)}
        {disabled}
        testId="report-period-start"
      />
    </label>
  {/if}
  <label class="text-sm">
    <span class="block font-medium mb-1">{asOfOnly ? 'Per Tanggal' : 'Sampai'}</span>
    <DateInput
      value={range.customEnd}
      onChange={(iso) => (range.customEnd = iso)}
      {disabled}
      testId={asOfOnly ? 'report-as-of' : 'report-period-end'}
    />
  </label>
{/if}
