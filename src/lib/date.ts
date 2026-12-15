import moment from 'moment';

function toMoment(value: string | Date | null | undefined) {
  if (!value) return null;
  const parsed =
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? moment(value, 'YYYY-MM-DD', true)
      : moment(value);
  return parsed.isValid() ? parsed : null;
}

/**
 * Formats a date for prose, headings, descriptions, banners, and dialogs.
 * Example: "Sunday, 12 December 2026"
 */
export function formatFullDate(value: string | Date | null | undefined): string {
  const m = toMoment(value);
  if (!m) return typeof value === 'string' ? value : '';
  return m.format('dddd, D MMMM YYYY');
}

/**
 * Formats a date for compact labels, inputs, and table cells.
 * Example: "12 Dec 2026"
 */
export function formatShortDate(value: string | Date | null | undefined): string {
  const m = toMoment(value);
  if (!m) return typeof value === 'string' ? value : '';
  return m.format('D MMM YYYY');
}

/**
 * Formats a date as ISO YYYY-MM-DD for form values and API queries.
 */
export function formatIsoDate(value: string | Date | null | undefined): string {
  const m = toMoment(value);
  if (!m) return '';
  return m.format('YYYY-MM-DD');
}

