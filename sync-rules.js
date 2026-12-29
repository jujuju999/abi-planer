// Abgleich: Regeln, wer gewinnt, was doppelt ist und wann ein Hinweis nötig ist. Reine Funktionen.

/** Die Einstellungen laufen wie ein Eintrag mit fester id mit. */
export const SETTINGS_ID = 'settings';

const STALE_MS = 24 * 60 * 60 * 1000;
const STALE_TEXT = 'Seit über einem Tag nicht abgeglichen. Auf deinen anderen Geräten fehlt, was du hier geändert hast.';

/** Zeitpunkt für eine Änderung: immer größer als der alte Stand, auch wenn die Uhren der Geräte voneinander abweichen. */
export const nextUpdated = (previous = 0, now = Date.now()) => Math.max(now, previous + 1);

/** Zeitpunkt für die Datenbank, sie nimmt nur ganze Zahlen ab 1. In von Hand gebauten Dateien fehlt er manchmal oder ist krumm. */
export const stampOf = (updated) => Math.max(1, Math.ceil(updated));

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

const contentKey = ({ date, time, title, subject, kind, dur, prio, note }) =>
  JSON.stringify([date, time, title.trim().toLowerCase(), subject, kind, dur, prio, note.trim()]);

/** Welcher von zwei gleichen übrig ist: der nicht abgehakte, sonst der ältere. */
const spareOf = (a, b) => [a, b].sort((x, y) => Number(x.done) - Number(y.done) || x.updated - y.updated || x.id.localeCompare(y.id))[0];

/**
 * Derselbe Eintrag, auf zwei Geräten einzeln angelegt: Einer reicht. Unterscheidet sich etwas, z. B. die Notiz, bleiben beide.
 * Zwei gleiche auf einem Gerät sind Absicht, darum bilden sich Paare nur zwischen hier und dort.
 * @param {object[]} here Einträge, die es nur auf diesem Gerät gab
 * @param {object[]} there Einträge, die es nur auf den anderen gab
 * @returns {string[]} ids, die wegkönnen
 */
export function duplicateIds(here, there) {
  const twins = new Map();
  there.forEach((entry) => twins.set(contentKey(entry), [...(twins.get(contentKey(entry)) ?? []), entry]));
  return here.flatMap((entry) => {
    const twin = twins.get(contentKey(entry))?.shift();
    return twin ? [spareOf(entry, twin).id] : [];
  });
}

/** Text für den Hinweis über der Ansicht, sonst null: Der Abgleich wird abgelehnt, oder es gab einen Tag lang keine Verbindung. */
export function syncProblem({ state, message, at }, now) {
  if (state === 'error') return message;
  return state === 'offline' && at > 0 && now - at > STALE_MS ? STALE_TEXT : null;
}
