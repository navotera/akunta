import { formatRupiah, money } from '@akunta/ui';

/**
 * Amount as shown on a report. With `thousands` the last three digits are dropped ("dalam
 * ribuan"): the value is divided by 1.000, rounded to a whole number and carries the unit
 * "rb" (CLDR Indonesian short form for ribu), so 1.501.234.567 reads "Rp 1.501.235 rb".
 * The unit keeps a scaled figure from passing for a full rupiah amount, with "." as the
 * thousands separator as everywhere else. Totals are rounded from the exact amounts, so a
 * column of rounded lines may differ from its total by a unit, as in any statement
 * presented in thousands.
 */
export function formatReportAmount(
  value: string | number,
  thousands: boolean,
  withSymbol = true,
): string {
  if (!thousands) return formatRupiah(value, { withSymbol });
  return `${formatRupiah(money(value).div(1000), { withSymbol })} rb`;
}
