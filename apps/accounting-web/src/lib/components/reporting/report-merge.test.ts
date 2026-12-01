import { describe, expect, it } from 'vitest';
import { formatPercent, percentChange, percentToneClass } from './report-merge.js';

describe('percent change', () => {
  it('is relative to the previous magnitude', () => {
    expect(percentChange('800', '500')).toBeCloseTo(60);
    expect(percentChange('100', '400')).toBeCloseTo(-75);
    // A loss that shrinks is an improvement, not a drop.
    expect(percentChange('-50', '-100')).toBeCloseTo(50);
    expect(percentChange('0', '300')).toBeCloseTo(-100);
  });

  it('has no value without a base', () => {
    expect(percentChange('100', '0')).toBeNull();
    expect(percentChange('0', '0.00')).toBeNull();
  });

  it('formats with sign, one decimal and the Indonesian decimal comma', () => {
    expect(formatPercent(12.54)).toBe('+12,5%');
    expect(formatPercent(-3)).toBe('-3,0%');
    expect(formatPercent(1234.5)).toBe('+1.234,5%');
    expect(formatPercent(0.02)).toBe('0,0%');
    expect(formatPercent(null)).toBe('-');
  });

  it('colours up green and down red, nothing else', () => {
    expect(percentToneClass(5)).toContain('5b9f78');
    expect(percentToneClass(-5)).toContain('c98481');
    expect(percentToneClass(0)).not.toContain('5b9f78');
    expect(percentToneClass(null)).not.toContain('c98481');
  });
});
