import { describe, expect, it } from 'vitest';
import { formatReportAmount } from './report-amount.js';

describe('formatReportAmount', () => {
  it('shows full rupiah by default', () => {
    expect(formatReportAmount('1501234567.00', false)).toBe('Rp 1.501.234.567');
    expect(formatReportAmount('1501234567', false, false)).toBe('1.501.234.567');
  });

  it('drops the last three digits, rounding to whole thousands', () => {
    expect(formatReportAmount('1501234567.00', true)).toBe('Rp 1.501.235');
    expect(formatReportAmount('1500499', true)).toBe('Rp 1.500');
    expect(formatReportAmount('1500500', true)).toBe('Rp 1.501');
    expect(formatReportAmount('1501234567', true, false)).toBe('1.501.235');
  });

  it('keeps sign and zero', () => {
    expect(formatReportAmount('-2500000', true)).toBe('Rp -2.500');
    expect(formatReportAmount('0.00', true)).toBe('Rp 0');
    expect(formatReportAmount('400', true)).toBe('Rp 0');
  });
});
