// When to remind the owner to export a backup: the private data lives only in this browser. Pure: no DOM, no storage.
export const BACKUP_KEY = 'bo-loc:backup:v1';
export const BACKUP_MIN_ENTRIES = 3;
export const BACKUP_MAX_DAYS = 30;
export const SNOOZE_DAYS = 14;
const DAY_MS = 864e5;

const time = (x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);

// Stored text -> { at: last export, snooze: no reminder before }, ms or null. Anything unreadable is null.
export function readBackup(text) {
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* corrupt: as if never saved */ }
  return { at: time(raw?.at), snooze: time(raw?.snooze) };
}
export const exported = (now) => ({ at: now, snooze: null });
export const snoozed = (state, now) => ({ at: state.at, snooze: now + SNOOZE_DAYS * DAY_MS });

// -> null | { kind: 'never' } | { kind: 'old', days }. Times the clock cannot explain (set back since) are ignored.
export function backupDue({ entries, syncOn, state, now }) {
  if (syncOn || !(entries >= BACKUP_MIN_ENTRIES)) return null;
  if (state.snooze !== null && now < state.snooze && state.snooze - now <= SNOOZE_DAYS * DAY_MS) return null;
  if (state.at === null || state.at - now > DAY_MS) return { kind: 'never' };
  const age = now - state.at;
  return age > BACKUP_MAX_DAYS * DAY_MS ? { kind: 'old', days: Math.floor(age / DAY_MS) } : null;
}
