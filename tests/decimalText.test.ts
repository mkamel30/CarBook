import { describe, it, expect } from 'vitest';
import { decimalTextToNumber, normalizeDecimalText } from '@/services/decimalText';

/**
 * Pinned from the measurements that caused this: in a `type=number` field,
 * "27٫5" arrives as "275" (the Arabic decimal separator is dropped) and an
 * in-progress "26." reports an empty value. The money rows are text fields now,
 * so these two functions own what a typed price may contain.
 */
describe('normalizeDecimalText', () => {
  it('keeps an ASCII decimal entry exactly as typed, including the trailing dot', () => {
    expect(normalizeDecimalText('26.50')).toBe('26.50');
    expect(normalizeDecimalText('26.')).toBe('26.');
  });

  it('accepts the Arabic decimal separator and normalises it to a point', () => {
    expect(normalizeDecimalText('27٫5')).toBe('27.5');
    expect(normalizeDecimalText('27,5')).toBe('27.5');
    expect(normalizeDecimalText('27،5')).toBe('27.5');
  });

  it('converts Arabic-Indic digits, alone and mixed with the separator', () => {
    expect(normalizeDecimalText('٣١٫٢')).toBe('31.2');
    expect(normalizeDecimalText('١٢٣')).toBe('123');
    expect(normalizeDecimalText('٠')).toBe('0');
  });

  it('never allows a second separator', () => {
    expect(normalizeDecimalText('1.2.3')).toBe('1.23');
    expect(normalizeDecimalText('1٫2٫3')).toBe('1.23');
  });

  it('drops everything that is not a digit or separator', () => {
    expect(normalizeDecimalText('EGP 26.5/l')).toBe('26.5');
    expect(normalizeDecimalText('-5')).toBe('5');
    expect(normalizeDecimalText('e5')).toBe('5');
    expect(normalizeDecimalText('')).toBe('');
    expect(normalizeDecimalText('abc')).toBe('');
  });

  it('is idempotent, so re-rendering the box cannot corrupt it', () => {
    for (const text of ['27٫5', '٣١٫٢', '1.2.3', '26.']) {
      const once = normalizeDecimalText(text);
      expect(normalizeDecimalText(once)).toBe(once);
    }
  });
});

describe('decimalTextToNumber', () => {
  it('reads the partial entries as the number they are', () => {
    expect(decimalTextToNumber('26.50')).toBe(26.5);
    expect(decimalTextToNumber('26.')).toBe(26);
    expect(decimalTextToNumber('.')).toBe(0);
    expect(decimalTextToNumber('')).toBe(0);
  });

  it('never returns NaN, so a stored price stays a usable number', () => {
    for (const text of ['', '.', '٫', '0', '12.34', '٩']) {
      const value = decimalTextToNumber(normalizeDecimalText(text));
      expect(Number.isFinite(value), text).toBe(true);
    }
  });

  it('round-trips a real pump price through both halves', () => {
    expect(decimalTextToNumber(normalizeDecimalText('٢٦٫٥'))).toBe(26.5);
    expect(decimalTextToNumber(normalizeDecimalText('26٫5'))).toBe(26.5);
  });
});
