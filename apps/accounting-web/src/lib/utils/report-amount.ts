import { formatRupiah, money } from '@akunta/ui';

/**
 * Amount as shown on a report. With `thousands` the last three digits are dropped ("dalam
 * ribuan"): the value is divided by 1.000 and rounded to a whole number, so 1.501.234.567
 * reads 1.501.235. Totals are rounded from the exact amounts, so a column of rounded lines may
 * differ from its total by a unit, as in any statement presented in thousands.
 */
export function formatReportAmount(
  value: string | number,
  thousands: boolean,
  withSymbol = true,
): string {
  return formatRupiah(thousands ? money(value).div(1000) : value, { withSymbol });
}
