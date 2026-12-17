import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Period } from '$lib/api/period.js';

const state = vi.hoisted(() => ({ available: [] as unknown[], activeId: null as string | null }));

vi.mock('$lib/stores/period.svelte.js', () => ({
  period: {
    get available() {
      return state.available;
    },
    get active() {
      return (state.available as Period[]).find((p) => p.id === state.activeId) ?? null;
    },
    refresh: vi.fn(async () => {}),
  },
}));

import { createReportRange } from './report-range.svelte.js';

function makePeriod(id: string, start: string, end: string, status: Period['status']): Period {
  return {
    id,
    name: `P-${id}`,
    start_date: start,
    end_date: end,
    status,
    closed_at: null,
    closed_by: null,
  };
}

describe('createReportRange', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 28)); // 28 Nov 2026 (local)
    state.available = [];
    state.activeId = null;
  });
  afterEach(() => vi.useRealTimers());

  it('selects the active period by default and exposes its dates', async () => {
    state.available = [
      makePeriod('p25', '2025-01-01', '2025-12-31', 'closed'),
      makePeriod('p26', '2026-01-01', '2026-12-31', 'open'),
    ];
    state.activeId = 'p26';
    const range = createReportRange();
    await range.init();

    expect(range.mode).toBe('period');
    expect(range.periodId).toBe('p26');
    expect(range.start).toBe('2026-01-01');
    expect(range.end).toBe('2026-12-31');
    // Newest period first.
    expect(range.periods.map((p) => p.id)).toEqual(['p26', 'p25']);
  });

  it('custom mode defaults to 1 January this year through today', async () => {
    state.available = [makePeriod('p26', '2026-01-01', '2026-12-31', 'open')];
    state.activeId = 'p26';
    const range = createReportRange();
    await range.init();
    range.mode = 'custom';

    expect(range.start).toBe('2026-01-01');
    expect(range.end).toBe('2026-11-28');

    range.customStart = '2026-03-01';
    range.customEnd = '2026-03-31';
    expect(range.start).toBe('2026-03-01');
    expect(range.end).toBe('2026-03-31');
  });

  it('falls back to custom mode when the entity has no periods', async () => {
    const range = createReportRange();
    await range.init();
    expect(range.mode).toBe('custom');
    range.mode = 'period';
    expect(range.mode).toBe('custom');
  });

  it('restores a saved snapshot', async () => {
    state.available = [
      makePeriod('p25', '2025-01-01', '2025-12-31', 'closed'),
      makePeriod('p26', '2026-01-01', '2026-12-31', 'open'),
    ];
    state.activeId = 'p26';
    const range = createReportRange();
    range.restore({ mode: 'period', periodId: 'p25' });
    await range.init();

    expect(range.periodId).toBe('p25');
    expect(range.start).toBe('2025-01-01');
    expect(range.end).toBe('2025-12-31');
  });

  describe('previous period (compare)', () => {
    it('uses the closest earlier period in period mode', async () => {
      state.available = [
        makePeriod('p24', '2024-01-01', '2024-12-31', 'closed'),
        makePeriod('p25', '2025-01-01', '2025-12-31', 'closed'),
        makePeriod('p26', '2026-01-01', '2026-12-31', 'open'),
      ];
      state.activeId = 'p26';
      const range = createReportRange();
      await range.init();

      expect(range.compare).toBe(false);
      expect(range.previous).toEqual({ start: '2025-01-01', end: '2025-12-31', label: 'P-p25' });

      range.periodId = 'p25';
      expect(range.previous.label).toBe('P-p24');
    });

    it('falls back to the same number of days right before the range', async () => {
      state.available = [makePeriod('p26', '2026-01-01', '2026-12-31', 'open')];
      state.activeId = 'p26';
      const range = createReportRange();
      await range.init();

      // Oldest period: nothing earlier, so the year before is used (365 days).
      expect(range.previous).toEqual({ start: '2025-01-01', end: '2025-12-31', label: null });

      range.mode = 'custom';
      range.customStart = '2026-03-01';
      range.customEnd = '2026-03-31';
      expect(range.previous).toEqual({ start: '2026-01-29', end: '2026-02-28', label: null });
    });

    it('keeps the compare choice in the snapshot', async () => {
      const range = createReportRange();
      range.compare = true;
      const copy = createReportRange();
      copy.restore(range.snapshot());
      expect(copy.compare).toBe(true);
    });
  });
});
