<script lang="ts">
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
  import DateInput from '$lib/components/ui/DateInput.svelte';
  import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';
  import Select from '$lib/components/ui/Select.svelte';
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
    /** Show the "Bandingkan periode sebelumnya" toggle (statement-style reports only). */
    comparable?: boolean;
    /** When set, the toggle is disabled and this explains why. */
    compareDisabledReason?: string | null;
    onCompareChange?: (value: boolean) => void | Promise<void>;
  }

  let {
    range,
    asOfOnly = false,
    disabled = false,
    comparable = false,
    compareDisabledReason = null,
    onCompareChange,
  }: Props = $props();

  const modes = $derived([
    {
      value: 'period' as ReportRangeMode,
      label: 'Periode',
      disabled: range.periods.length === 0,
      testId: 'report-range-mode-period',
    },
    {
      value: 'custom' as ReportRangeMode,
      label: 'Rentang Tanggal',
      testId: 'report-range-mode-custom',
    },
  ]);

  /** Dates are not printed beside or inside the dropdown; they show as a tooltip on hover. */
  function periodDates(p: { start_date: string; end_date: string }): string {
    return `${formatDate(p.start_date)} s/d ${formatDate(p.end_date)}`;
  }

  const periodOptions = $derived(
    range.periods.map((p) => ({ value: p.id, label: p.name, title: periodDates(p) })),
  );
</script>

<div class="text-sm">
  <span class="block font-medium mb-1">Filter</span>
  <SegmentedControl
    value={range.mode}
    options={modes}
    {disabled}
    onValueChange={(next) => (range.mode = next)}
    ariaLabel="Mode filter tanggal laporan"
    class="inline-flex h-9 items-center gap-1 rounded-full border border-border-default bg-card-bg p-0.5 shadow-xs"
    itemClass={(_, active) =>
      `rounded-full px-3 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        active ? 'bg-primary text-white' : 'text-text-muted hover:text-text-default'
      }`}
  />
</div>

{#if range.mode === 'period'}
  <label class="text-sm">
    <span class="block font-medium mb-1">Periode</span>
    <span
      class="block"
      title={range.selectedPeriod
        ? `${range.selectedPeriod.name}: ${periodDates(range.selectedPeriod)}`
        : undefined}
    >
      <Select
        value={range.periodId}
        options={periodOptions}
        {disabled}
        class="min-w-56"
        ariaLabel="Periode"
        testId="report-period"
        onValueChange={(id) => (range.periodId = id)}
      />
    </span>
  </label>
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

{#if comparable}
  <label
    class="flex h-9 items-center gap-2 text-sm {compareDisabledReason ? 'text-text-muted' : ''}"
    title={compareDisabledReason ?? undefined}
  >
    <Checkbox
      checked={range.compare && !compareDisabledReason}
      disabled={disabled || Boolean(compareDisabledReason)}
      testId="report-compare"
      onCheckedChange={(next) => {
        range.compare = next;
        void onCompareChange?.(range.compare);
      }}
    />
    <!-- The previous range sits on a second, smaller line so the filter row stays one line. -->
    <span class="flex flex-col leading-tight">
      <span>Bandingkan periode sebelumnya</span>
      {#if range.compare && !compareDisabledReason}
        <span class="text-xs text-text-muted" data-testid="report-compare-range"
          >{asOfOnly
            ? `Per ${formatDate(range.previous.end)}`
            : `${formatDate(range.previous.start)} s/d ${formatDate(range.previous.end)}`}</span
        >
      {/if}
    </span>
  </label>
{/if}
