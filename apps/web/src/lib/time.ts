/** Observed-time entry in site time (WAT, +01:00). Demo day per TRD §16: 2026-11-22. */
export const DEMO_DAY = '2026-11-22';
const RE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})$/;

/** "2026-11-22 16:30" → "2026-11-22T16:30:00+01:00", or null if malformed. */
export function parseLocal(v: string): string | null {
  const m = RE.exec(v.trim());
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}:${m[3]}:00+01:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

/** ISO → "2026-11-22 16:30" in WAT. */
export function toLocalInput(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 60 * 60_000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

/** Default observed time: 5 minutes after the asset's latest observed record, else 16:30 on the demo day. */
export function defaultObserved(latestObservedIso: string | null): string {
  if (!latestObservedIso) return `${DEMO_DAY} 16:30`;
  return toLocalInput(new Date(new Date(latestObservedIso).getTime() + 5 * 60_000).toISOString());
}
