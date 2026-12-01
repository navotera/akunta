import { formatReportAmount } from '$lib/utils/report-amount.js';

const STORAGE_KEY = 'akunta.report.thousands';

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const state = $state({ thousands: read() });

/** Display preference shared by every report: amounts in thousands ("dalam ribuan"). */
export const reportDisplay = {
  get thousands() {
    return state.thousands;
  },
  set thousands(value: boolean) {
    state.thousands = value;
    try {
      localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
    } catch {
      // Remembering the choice is a convenience only.
    }
  },
};

/** Report amount in the current display unit. Reactive: reads the preference when called. */
export function fmtAmount(value: string | number): string {
  return formatReportAmount(value, state.thousands);
}
