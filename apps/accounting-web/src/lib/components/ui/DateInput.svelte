<script lang="ts">
  /**
   * Date picker that shows the value in the workspace date format while keeping ISO
   * `YYYY-MM-DD` for binding/transport, to stay compatible with the backend
   * `date_format:Y-m-d` validators.
   */
  import { getLocalTimeZone, parseDate, today, type DateValue } from '@internationalized/date';
  import {
    Calendar as CalendarIcon,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
  } from '@lucide/svelte';
  import { DatePicker } from 'bits-ui';
  import { formatDate } from '$lib/utils/date.js';

  interface Props {
    value: string;
    onChange: (iso: string) => void;
    placeholder?: string;
    disabled?: boolean;
    /** Offers a button that empties the value; for optional dates and filters. */
    clearable?: boolean;
    /** Needed when the input is not inside a label. */
    ariaLabel?: string;
    /** Optional pass-through className for outer wrapper. */
    class?: string;
    /** On the trigger button; its `data-value` holds the ISO date for E2E hooks. */
    testId?: string;
  }

  let {
    value,
    onChange,
    placeholder = 'Pilih tanggal',
    disabled = false,
    clearable = false,
    ariaLabel,
    class: extraClass = '',
    testId,
  }: Props = $props();

  const selected = $derived(toDate(value));
  const display = $derived(value ? formatDate(value) : '');

  let open = $state(false);
  let month = $state<DateValue>(today(getLocalTimeZone()));
  // Clicking the heading swaps the day grid for the twelve months. bits-ui only has a native
  // <select> for this, which the project does not use.
  let choosingMonth = $state(false);
  let headingButton = $state<HTMLButtonElement>();

  const MONTHS = Array.from({ length: 12 }, (_, index) => ({
    long: new Date(2000, index, 1).toLocaleDateString('id-ID', { month: 'long' }),
    short: new Date(2000, index, 1).toLocaleDateString('id-ID', { month: 'short' }),
  }));

  function toDate(iso: string): DateValue | undefined {
    try {
      return iso ? parseDate(iso.slice(0, 10)) : undefined;
    } catch {
      return undefined;
    }
  }

  function onOpenChange(next: boolean) {
    if (!next) return;
    month = selected ?? today(getLocalTimeZone());
    choosingMonth = false;
  }

  function chooseMonth(number: number) {
    month = month.set({ month: number });
    choosingMonth = false;
    headingButton?.focus();
  }

  function pick(iso: string) {
    onChange(iso);
    open = false;
  }

  const navClass =
    'grid h-8 w-8 place-items-center rounded-md text-text-muted hover:bg-page-bg hover:text-text-default focus-visible:outline-2 focus-visible:outline-primary';
</script>

<div class="relative inline-flex w-full {extraClass}">
  <DatePicker.Root
    bind:open
    bind:value={() => selected, (next) => onChange(next?.toString() ?? '')}
    bind:placeholder={month}
    {onOpenChange}
    {disabled}
    locale="id-ID"
    weekdayFormat="short"
    calendarLabel="Pilih tanggal"
    fixedWeeks
    preventDeselect
    initialFocus
  >
    <DatePicker.Trigger
      {disabled}
      data-testid={testId}
      data-value={value}
      aria-label={ariaLabel ? `${ariaLabel}: ${display || placeholder}` : undefined}
      class="ak-form-control flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border-default bg-white px-2 py-1.5 text-left text-sm font-normal focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 {display
        ? 'text-text-default'
        : 'text-text-muted'}"
    >
      <span class="truncate">{display || placeholder}</span>
      <CalendarIcon class="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
    </DatePicker.Trigger>
    <DatePicker.Portal>
      <DatePicker.Content
        align="start"
        sideOffset={4}
        collisionPadding={8}
        data-testid="date-picker"
        class="z-[70] rounded-md border border-border-default bg-card-bg p-3 text-sm text-text-default shadow-lg focus:outline-none"
      >
        <DatePicker.Calendar>
          {#snippet children({ months, weekdays })}
            <DatePicker.Header class="flex items-center justify-between">
              <div class="flex">
                <button
                  type="button"
                  class={navClass}
                  aria-label="Tahun sebelumnya"
                  onclick={() => (month = month.subtract({ years: 1 }))}
                >
                  <ChevronsLeft class="h-4 w-4" aria-hidden="true" />
                </button>
                <DatePicker.PrevButton
                  class="{navClass} {choosingMonth ? 'invisible' : ''}"
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft class="h-4 w-4" aria-hidden="true" />
                </DatePicker.PrevButton>
              </div>
              <button
                bind:this={headingButton}
                type="button"
                class="rounded-md px-2 py-1 font-semibold text-text-strong hover:bg-page-bg focus-visible:outline-2 focus-visible:outline-primary"
                aria-expanded={choosingMonth}
                title={choosingMonth ? 'Kembali ke tanggal' : 'Pilih bulan'}
                onclick={() => (choosingMonth = !choosingMonth)}
              >
                {choosingMonth ? month.year : `${MONTHS[month.month - 1].long} ${month.year}`}
              </button>
              <div class="flex">
                <DatePicker.NextButton
                  class="{navClass} {choosingMonth ? 'invisible' : ''}"
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight class="h-4 w-4" aria-hidden="true" />
                </DatePicker.NextButton>
                <button
                  type="button"
                  class={navClass}
                  aria-label="Tahun berikutnya"
                  onclick={() => (month = month.add({ years: 1 }))}
                >
                  <ChevronsRight class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </DatePicker.Header>
            {#if choosingMonth}
              <div
                class="mt-2 grid h-60 w-[15.75rem] grid-cols-3 gap-1"
                role="group"
                aria-label="Pilih bulan"
              >
                {#each MONTHS as item, index (index)}
                  <button
                    type="button"
                    class="rounded-md hover:bg-page-bg focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-white"
                    aria-label={item.long}
                    aria-pressed={month.month === index + 1}
                    onclick={() => chooseMonth(index + 1)}>{item.short}</button
                  >
                {/each}
              </div>
            {:else}
              {#each months as grid (grid.value)}
                <DatePicker.Grid class="mt-2 border-collapse">
                  <DatePicker.GridHead>
                    <DatePicker.GridRow class="flex">
                      {#each weekdays as day, index (index)}
                        <DatePicker.HeadCell
                          class="w-9 py-1 text-center text-xs font-medium text-text-muted"
                          >{day}</DatePicker.HeadCell
                        >
                      {/each}
                    </DatePicker.GridRow>
                  </DatePicker.GridHead>
                  <DatePicker.GridBody>
                    {#each grid.weeks as week, index (index)}
                      <DatePicker.GridRow class="flex">
                        {#each week as date (date.toString())}
                          <DatePicker.Cell {date} month={grid.value} class="p-0">
                            <DatePicker.Day
                              class="grid h-9 w-9 cursor-pointer select-none place-items-center rounded-md hover:bg-page-bg focus-visible:outline-2 focus-visible:outline-primary data-[outside-month]:pointer-events-none data-[outside-month]:opacity-35 data-[today]:font-bold [&[data-today]:not([data-selected])]:text-primary data-[selected]:bg-primary data-[selected]:font-semibold data-[selected]:text-white"
                            />
                          </DatePicker.Cell>
                        {/each}
                      </DatePicker.GridRow>
                    {/each}
                  </DatePicker.GridBody>
                </DatePicker.Grid>
              {/each}
            {/if}
          {/snippet}
        </DatePicker.Calendar>
        <div class="mt-2 flex justify-between border-t border-border-soft pt-2">
          <button
            type="button"
            class="rounded-md px-2 py-1 font-medium text-primary hover:bg-page-bg"
            onclick={() => pick(today(getLocalTimeZone()).toString())}>Hari ini</button
          >
          {#if clearable && value}
            <button
              type="button"
              class="rounded-md px-2 py-1 font-medium text-text-muted hover:bg-page-bg"
              onclick={() => pick('')}>Hapus</button
            >
          {/if}
        </div>
      </DatePicker.Content>
    </DatePicker.Portal>
  </DatePicker.Root>
</div>
