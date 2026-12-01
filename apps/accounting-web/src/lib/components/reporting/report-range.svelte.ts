import { period } from '$lib/stores/period.svelte.js';
import type { Period } from '$lib/api/period.js';
import { addDaysIso, daysBetweenIso, getStartOfYearIso, getTodayIso } from '$lib/utils/date.js';

export type ReportRangeMode = 'period' | 'custom';

export interface ReportRangeSnapshot {
  mode: ReportRangeMode;
  periodId: string;
  customStart: string;
  customEnd: string;
  compare: boolean;
}

/**
 * State for the report date filter shared by every page under /laporan.
 *
 * - `period` mode (default): a period chosen from the entity's periods, initially
 *   the active period. The effective range is the period's start/end date.
 * - `custom` mode: free date range, initially 1 Jan this year → today.
 *
 * If no period can be loaded (none exist, or loading failed) the filter falls back
 * to `custom` so the report is always usable.
 */
export function createReportRange() {
  const state = $state<ReportRangeSnapshot & { loading: boolean }>({
    mode: 'period',
    periodId: '',
    customStart: getStartOfYearIso(),
    customEnd: getTodayIso(),
    compare: false,
    loading: false,
  });

  const periods = $derived<Period[]>(
    [...period.available].sort((a, b) => b.start_date.localeCompare(a.start_date)),
  );
  const selectedPeriod = $derived(periods.find((p) => p.id === state.periodId) ?? null);

  const start = $derived(
    state.mode === 'period' && selectedPeriod ? selectedPeriod.start_date : state.customStart,
  );
  const end = $derived(
    state.mode === 'period' && selectedPeriod ? selectedPeriod.end_date : state.customEnd,
  );

  /**
   * The range compared against when "Bandingkan periode sebelumnya" is on.
   * Period mode: the closest period that ends before the selected one starts.
   * Otherwise (custom range, or no earlier period): the same number of days directly before.
   */
  const previous = $derived.by(() => {
    const length = daysBetweenIso(start, end) + 1;
    const earlier =
      state.mode === 'period' && selectedPeriod
        ? periods
            .filter((p) => p.end_date < selectedPeriod.start_date)
            .sort((a, b) => b.end_date.localeCompare(a.end_date))[0]
        : undefined;
    if (earlier) {
      return { start: earlier.start_date, end: earlier.end_date, label: earlier.name };
    }
    const prevEnd = addDaysIso(start, -1);
    return { start: addDaysIso(prevEnd, -(length - 1)), end: prevEnd, label: null };
  });

  function pickDefaultPeriodId(): string {
    const active = period.active;
    if (active) return active.id;
    return periods.find((p) => p.status === 'open')?.id ?? periods[0]?.id ?? '';
  }

  return {
    get mode() {
      return state.mode;
    },
    set mode(value: ReportRangeMode) {
      state.mode = value === 'period' && periods.length === 0 ? 'custom' : value;
    },
    get periodId() {
      return state.periodId;
    },
    set periodId(value: string) {
      state.periodId = value;
    },
    get customStart() {
      return state.customStart;
    },
    set customStart(value: string) {
      state.customStart = value;
    },
    get customEnd() {
      return state.customEnd;
    },
    set customEnd(value: string) {
      state.customEnd = value;
    },
    get compare() {
      return state.compare;
    },
    set compare(value: boolean) {
      state.compare = value;
    },
    /** Range used for the comparison column(s). */
    get previous() {
      return previous;
    },
    get loading() {
      return state.loading;
    },
    get periods() {
      return periods;
    },
    get selectedPeriod() {
      return selectedPeriod;
    },
    /** Effective range sent to the report API (ISO dates). */
    get start() {
      return start;
    },
    get end() {
      return end;
    },

    /** Loads periods and selects the active one. Safe to call repeatedly. */
    async init(): Promise<void> {
      state.loading = true;
      try {
        if (period.available.length === 0) await period.refresh();
      } finally {
        state.loading = false;
      }
      if (!periods.some((p) => p.id === state.periodId)) state.periodId = pickDefaultPeriodId();
      if (periods.length === 0) state.mode = 'custom';
    },

    snapshot(): ReportRangeSnapshot {
      return {
        mode: state.mode,
        periodId: state.periodId,
        customStart: state.customStart,
        customEnd: state.customEnd,
        compare: state.compare,
      };
    },

    restore(saved: Partial<ReportRangeSnapshot> | undefined): void {
      if (!saved) return;
      if (saved.mode) state.mode = saved.mode;
      if (saved.periodId) state.periodId = saved.periodId;
      if (saved.customStart) state.customStart = saved.customStart;
      if (saved.customEnd) state.customEnd = saved.customEnd;
      if (typeof saved.compare === 'boolean') state.compare = saved.compare;
    },
  };
}

export type ReportRange = ReturnType<typeof createReportRange>;
