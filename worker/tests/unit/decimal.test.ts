import { describe, expect, it } from 'vitest';
import { fromScaled, parseDecimal, roundHalfAway, toScaled } from '../../src/lib/decimal';
import { unitCostRational } from '../../src/domain/imports';
import { sniffImage } from '../../src/routes/files';
import { isYmd, vnCodeDay, vnToday } from '../../src/lib/time';
import { ciKey } from '../../src/lib/validate';

describe('decimal helpers (numeric semantics of PostgreSQL)', () => {
  it('rounds half away from zero like round(numeric)', () => {
    expect(roundHalfAway(5n, 2n)).toBe(3n);
    expect(roundHalfAway(-5n, 2n)).toBe(-3n);
    expect(roundHalfAway(7n, 3n)).toBe(2n);
    expect(roundHalfAway(-7n, 3n)).toBe(-2n);
    expect(roundHalfAway(1n, -2n)).toBe(-1n);
    expect(() => roundHalfAway(1n, 0n)).toThrow();
  });

  it('parses JSON numbers exactly', () => {
    expect(parseDecimal(0.1, 'x')).toEqual({ n: 1n, d: 10n });
    expect(parseDecimal('3650.1234', 'x')).toEqual({ n: 36501234n, d: 10000n });
    expect(parseDecimal(1e21, 'x')).toEqual({ n: 1000000000000000000000n, d: 1n });
    expect(parseDecimal(-2.5, 'x')).toEqual({ n: -25n, d: 10n });
    expect(() => parseDecimal('abc', 'Giá')).toThrow('Giá không phải là số hợp lệ.');
    expect(() => parseDecimal(Number.NaN, 'Giá')).toThrow();
  });

  it('scales like numeric(p, s) on insert', () => {
    expect(toScaled(12.345, 2, 'x', 12)).toBe(1235); // 12.345 -> 12.35
    expect(toScaled(-12.345, 2, 'x', 12)).toBe(-1235);
    expect(toScaled(3600, 4, 'x', 8)).toBe(36_000_000);
    expect(toScaled(0.0005, 3, 'x', 7)).toBe(1);
    expect(() => toScaled(123456789, 4, 'Tỷ giá', 8)).toThrow('Tỷ giá vượt quá giới hạn cho phép.');
    expect(fromScaled(1235, 2)).toBe(12.35);
    expect(fromScaled(null, 2)).toBeNull();
  });

  it('computes import unit cost as in supabase/tests/10 (75.600 đ)', () => {
    // 10 × 20 CNY × 3600 + ship 10 CNY × 3600 shared by 10 pieces => 75,600 per piece
    expect(unitCostRational(2000, 36_000_000, 1000, 10, { n: 0n, d: 1n }, 0)).toBe(75_600n);
    // weight 1.375 kg × 31,500 đ/kg added per piece
    expect(unitCostRational(2000, 36_000_000, 0, 10, { n: 1375n, d: 1000n }, 31_500)).toBe(72_000n + 43_313n);
    // no quantity -> no domestic share, no division by zero
    expect(unitCostRational(100, 35_000_000, 500, 0, { n: 0n, d: 1n }, 0)).toBe(3_500n);
  });
});

describe('misc helpers', () => {
  it('detects real image types from magic bytes', () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImage(new TextEncoder().encode('RIFF1234WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it('uses Vietnam time for business dates and codes', () => {
    const lateUtc = new Date('2026-12-15T18:30:00Z'); // 01:30 on Dec 16 in Vietnam
    expect(vnToday(lateUtc)).toBe('2026-12-16');
    expect(vnCodeDay(lateUtc)).toBe('261216');
    expect(isYmd('2026-02-29')).toBe(false);
    expect(isYmd('2028-02-29')).toBe(true);
  });

  it('compares Vietnamese names case-insensitively', () => {
    expect(ciKey('  XE Ô TÔ ')).toBe(ciKey('Xe ô tô'));
  });
});
