/**
 * Display helpers. MORVEN shows times as HH:MM in the site's zone (WAT, +01:00) with both
 * observed and recorded times available, and shows null as words, never 0 (README voice rules).
 */
export const SITE_TZ = 'Africa/Lagos';
export const SITE_TZ_LABEL = 'WAT +01:00';

const hm = new Intl.DateTimeFormat('en-GB', { timeZone: SITE_TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dhm = new Intl.DateTimeFormat('en-GB', { timeZone: SITE_TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

/** "16:12" in site time, or null when there is no time. */
export function hhmm(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : hm.format(d);
}

/** "22 Nov, 16:12" in site time. */
export function dayTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dhm.format(d);
}

/** The offset the author recorded, e.g. "+01:00", or "Z". */
export function offsetOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /([+-]\d{2}:\d{2}|Z)$/.exec(iso);
  return m ? m[1]! : null;
}

export const orWords = (v: string | number | null | undefined, words = 'Not recorded') => (v === null || v === undefined || v === '' ? words : String(v));

const ROLE_WORDS: Record<string, string> = { TECHNICIAN: 'Technician', SHIFT_LEAD: 'Shift lead', SUPERVISOR: 'Supervisor', ADMIN: 'Admin' };
export const roleWords = (r: string | null | undefined) => (r ? ROLE_WORDS[r] ?? r : 'Unknown role');

const SOURCE_WORDS: Record<string, string> = { HUMAN_NOTE: 'Human note', INSPECTION_RECORD: 'Inspection record', FUNCTIONAL_TEST: 'Functional test', CORRECTION: 'Correction' };
export const sourceWords = (s: string) => SOURCE_WORDS[s] ?? s;

export const cx = (...xs: Array<string | false | null | undefined>) => xs.filter(Boolean).join(' ');
