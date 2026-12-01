import type { GeneralSettings, LocalizationSettings } from '@/features/settings/finance/types/tenant-settings';

type DisplayPreferences = Pick<GeneralSettings, 'timezone' | 'dateFormat' | 'timeFormat' | 'weekStartsOn' | 'enableBranchTimezones'> & {
  locale: string;
  branchTimezone?: string;
};

const defaults: DisplayPreferences = {
  timezone: 'UTC', dateFormat: 'YYYY-MM-DD', timeFormat: '24h',
  weekStartsOn: 'monday', enableBranchTimezones: false, locale: 'en-US',
};
let preferences = defaults;

/** Display configuration from the signed-in tenant. Never used to change stored UTC timestamps. */
export function setDisplayPreferences(general?: GeneralSettings, localization?: LocalizationSettings, branchTimezone?: string) {
  preferences = general ? {
    ...general,
    locale: localization?.locale || 'en-US',
    branchTimezone: general.enableBranchTimezones ? branchTimezone : undefined,
  } : defaults;
}

export function getDisplayPreferences() { return preferences; }

function validTimezone(value: string | undefined): string {
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return value || 'UTC'; }
  catch { return 'UTC'; }
}

function displayDate(value: string | Date, timezone: string): string {
  // A date-only business value has no timezone and must not shift calendar days.
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = dateOnly ? new Date(`${value}T00:00:00Z`) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: dateOnly ? 'UTC' : timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const year = read('year'), month = read('month'), day = read('day');
  switch (preferences.dateFormat) {
    case 'DD/MM/YYYY': return `${day}/${month}/${year}`;
    case 'MM/DD/YYYY': return `${month}/${day}/${year}`;
    default: return `${year}-${month}-${day}`;
  }
}

function displayTimezone(branchTimezone?: string) {
  return validTimezone(preferences.enableBranchTimezones
    ? branchTimezone || preferences.branchTimezone || preferences.timezone
    : preferences.timezone);
}

/** ISO calendar key in the configured display zone for date filters and week ranges. */
export function calendarDateKey(value: Date = new Date(), branchTimezone?: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: displayTimezone(branchTimezone), year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}`;
}

export function formatDate(value: string | Date, branchTimezone?: string): string {
  if (!value) return '';
  return displayDate(value, displayTimezone(branchTimezone));
}

export function formatDateTime(value: string | Date, branchTimezone?: string): string {
  if (!value) return '';
  const timezone = displayTimezone(branchTimezone);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = new Intl.DateTimeFormat(preferences.locale, {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: preferences.timeFormat === '12h',
  }).format(date);
  return `${displayDate(value, timezone)} ${time}`;
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat(preferences.locale, { style: 'currency', currency }).format(amount);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(preferences.locale).format(value);
}
