import { describe, expect, it, vi } from 'vitest';
import { generateSafeCsv, sanitizeCsvCell } from '@/lib/csv';

vi.mock('@/db', () => ({ db: {} }));

import { computeShiftUtcBounds } from '@/lib/shifts';

describe('Shift Timezone & Overnight Bounds', () => {
  it('converts Asia/Jakarta daytime shift to UTC', () => {
    const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
      '2026-12-01',
      '08:00:00',
      '17:00:00',
      false,
      'Asia/Jakarta'
    );

    expect(startAtUTC.toISOString()).toBe('2026-12-01T01:00:00.000Z');
    expect(endAtUTC.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('rolls overnight cross-midnight shift end date to the next calendar day', () => {
    const { startAtUTC, endAtUTC } = computeShiftUtcBounds(
      '2026-12-01',
      '22:00:00',
      '06:00:00',
      true,
      'Asia/Jakarta'
    );

    expect(startAtUTC.toISOString()).toBe('2026-12-01T15:00:00.000Z');
    expect(endAtUTC.toISOString()).toBe('2026-12-01T23:00:00.000Z');
  });
});

describe('CSV Formula-Injection Protection', () => {
  it('neutralizes cells starting with =, +, -, @, tab, or CR', () => {
    expect(sanitizeCsvCell('=CMD()')).toBe('"\'=CMD()"');
    expect(sanitizeCsvCell('+1234')).toBe('"\'+1234"');
    expect(sanitizeCsvCell('-100')).toBe('"\'-100"');
    expect(sanitizeCsvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(sanitizeCsvCell('Safe "Text"')).toBe('"Safe ""Text"""');
  });

  it('generates valid CRLF CSV output', () => {
    const csv = generateSafeCsv(['Name', 'Note'], [['Budi', '=HYPERLINK("x")']]);
    expect(csv).toBe('"Name","Note"\r\n"Budi","\'=HYPERLINK(""x"")"');
  });
});
