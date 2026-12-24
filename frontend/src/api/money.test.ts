import { describe, expect, it } from 'vitest';
import { addMoney, compareMoney, formatMoney, multiplyMoney, normalizeLegacyMoney, parseMoney, subtractMoney } from './money';

describe('TC-MONEY-32: exact integer VND', () => {
  it('computes beyond Number precision', () => {
    expect(addMoney('9007199254740992', '1')).toBe('9007199254740993');
    expect(subtractMoney('9007199254740993', '1')).toBe('9007199254740992');
    expect(multiplyMoney('4503599627370496', 2)).toBe('9007199254740992');
    expect(compareMoney('9007199254740993', '9007199254740992')).toBe(1);
    expect(formatMoney('1234567')).toBe('1.234.567 ₫');
  });
  it('rejects invalid, negative and overflowing values', () => {
    for (const value of ['-1', '1e9', '1.0', '', '01', '9223372036854775808']) expect(() => parseMoney(value)).toThrow();
    expect(() => addMoney('9223372036854775807', '1')).toThrow();
    expect(() => subtractMoney('0', '1')).toThrow();
    expect(() => multiplyMoney('1', 0.5)).toThrow();
  });
  it('reads exact legacy browser values without accepting imprecise numbers', () => {
    expect(normalizeLegacyMoney(199000)).toBe('199000');
    expect(() => normalizeLegacyMoney(9007199254740992)).toThrow();
  });
});
