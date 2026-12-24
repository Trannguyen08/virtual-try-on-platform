/** Exact non-negative VND values within PostgreSQL signed BIGINT. */
export type Money = string;
const MAX = 9223372036854775807n;
export function parseMoney(value: string): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) throw new Error('Invalid money');
  const result = BigInt(value);
  if (result > MAX) throw new Error('Money overflow');
  return result;
}
/** Read old browser storage without accepting already-imprecise numbers. */
export function normalizeLegacyMoney(value: unknown): Money {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('Unsafe legacy money');
    value = String(value);
  }
  if (typeof value !== 'string') throw new Error('Invalid legacy money');
  parseMoney(value);
  return value;
}
function checked(value: bigint): Money {
  if (value < 0n || value > MAX) throw new Error('Money out of range');
  return value.toString();
}
export const addMoney = (a: Money, b: Money): Money => checked(parseMoney(a) + parseMoney(b));
export const subtractMoney = (a: Money, b: Money): Money => checked(parseMoney(a) - parseMoney(b));
export function multiplyMoney(a: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Invalid quantity');
  return checked(parseMoney(a) * BigInt(quantity));
}
export const compareMoney = (a: Money, b: Money): number => parseMoney(a) < parseMoney(b) ? -1 : parseMoney(a) > parseMoney(b) ? 1 : 0;
export const serializeMoney = (value: bigint): Money => checked(value);
export const formatMoney = (value: Money): string => `${new Intl.NumberFormat('vi-VN').format(parseMoney(value))} ₫`;
