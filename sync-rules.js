// Abgleich: Regeln, wer gewinnt, was doppelt ist und wann ein Hinweis nötig ist. Reine Funktionen.

/** Die Einstellungen laufen wie ein Eintrag mit fester id mit. */
export const SETTINGS_ID = 'settings';

const STALE_MS = 24 * 60 * 60 * 1000;
const STALE_TEXT = 'Seit über einem Tag nicht abgeglichen. Auf deinen anderen Geräten fehlt, was du hier geändert hast.';

/** Zeitpunkt für eine Änderung: immer größer als der alte Stand, auch wenn die Uhren der Geräte voneinander abweichen. */
export const nextUpdated = (previous = 0, now = Date.now()) => Math.max(now, previous + 1);

/**
 * Was von den anderen Geräten übernommen wird: nur, was neuer ist als hier.
 * @param {{ id: string, updated: number, deleted: boolean, data: object | null }[]} remote
 * @param {Map<string, number>} local Stand je Eintrag auf diesem Gerät
 * @param {Map<string, number>} pending eigene Änderungen (auch Löschungen), die noch nicht hochgeladen sind
 */
export function pickRemote(remote, local, pending) {
  const newer = remote.filter(({ id, updated }) => updated > Math.max(local.get(id) ?? 0, pending.get(id) ?? 0));
  const entries = newer.filter(({ id }) => id !== SETTINGS_ID);
  return {
    newer,
    put: entries.filter((item) => !item.deleted).map((item) => item.data),
    remove: entries.filter((item) => item.deleted && local.has(item.id)).map((item) => item.id),
    settings: newer.find(({ id, deleted }) => id === SETTINGS_ID && !deleted) ?? null,
  };
}

const contentKey = ({ date, time, title, subject, kind }) => [date, time, title.trim().toLowerCase(), subject, kind].join('|');

/** Derselbe Eintrag, auf zwei Geräten einzeln angelegt: Der neuere bleibt. @returns {string[]} ids der übrigen */
export function duplicateIds(entries) {
  const newestFirst = [...entries].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id));
  const kept = new Map();
  return newestFirst.filter((entry) => {
    const key = contentKey(entry);
    if (kept.has(key)) return true;
    kept.set(key, entry.id);
    return false;
  }).map((entry) => entry.id);
}

/** Text für den Hinweis über der Ansicht, sonst null: Der Abgleich wird abgelehnt, oder es gab einen Tag lang keine Verbindung. */
export function syncProblem({ state, message, at }, now) {
  if (state === 'error') return message;
  return state === 'offline' && at > 0 && now - at > STALE_MS ? STALE_TEXT : null;
}
