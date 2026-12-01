const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Escapes a CSV cell value and neutralizes spreadsheet formula injection
 * by prefixing dangerous leading characters with a single quote (').
 */
export const sanitizeCsvCell = (
  value: string | number | boolean | null | undefined
): string => {
  if (value === null || value === undefined) {
    return '""';
  }

  let str = String(value);
  if (str.length > 0 && FORMULA_PREFIXES.some((prefix) => str.startsWith(prefix))) {
    str = `'${str}`;
  }

  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
};

/**
 * Generates a complete RFC-4180 CSV string with formula-injection protection.
 */
export const generateSafeCsv = (
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string => {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return [headerLine, ...dataLines].join('\r\n');
};

