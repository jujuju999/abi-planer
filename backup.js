// Sicherung: Export als JSON und Import mit Zusammenführen per id (reine Funktionen, ohne DOM).
// Beim Import gewinnt je id der neuere Stand nach `updated`; Einstellungen werden nur übernommen,
// wenn auf diesem Gerät noch die Standardwerte stehen (z. B. neues iPhone).

import { DEFAULT_SETTINGS, ENTRY_FIELDS, mergeSettings, pickFields, validateEntry, validateSettings } from './db.js';
import { nextUpdated } from './sync-rules.js';

export const BACKUP_FORMAT = 'abi-planer-backup';
export const BACKUP_VERSION = 1;

const SETTINGS_FIELDS = Object.freeze(Object.keys(DEFAULT_SETTINGS));
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const REMIND_FROM_ENTRIES = 10;
const REMIND_AFTER_WEEKS = 4;

/** @returns {{ format: string, version: number, exported: string, settings: object, entries: object[] }} */
export function createBackup({ entries, settings, now }) {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exported: now.toISOString(), settings, entries };
}

export const backupFileName = (today) => `abi-planer-${today}.json`;

const timestamp = (value) => (Number.isFinite(value) ? value : 0);

/** Eintrag aus der Datei säubern; null, wenn er ungültig ist. */
function cleanEntry(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  const entry = { ...pickFields(raw, ENTRY_FIELDS), created: timestamp(raw.created), updated: timestamp(raw.updated) };
  return validateEntry(entry).length === 0 ? entry : null;
}

function cleanSettings(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  const settings = mergeSettings(pickFields(raw, SETTINGS_FIELDS));
  return validateSettings(settings).length === 0 ? settings : null;
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
}

/**
 * Liest eine Sicherung. Wirft bei fremden oder kaputten Dateien eine deutsche Fehlermeldung.
 * @returns {{ entries: object[], settings: object | null, invalid: number }}
 */
export function parseBackup(text) {
  const data = readJson(text);
  if (data?.format !== BACKUP_FORMAT || !Array.isArray(data.entries)) throw new Error('Das ist keine Sicherung vom Abi-Planer.');
  if (data.version > BACKUP_VERSION) throw new Error('Diese Sicherung stammt aus einer neueren Version des Abi-Planers.');
  const cleaned = data.entries.map(cleanEntry);
  const entries = cleaned.filter(Boolean);
  return { entries, settings: cleanSettings(data.settings), invalid: cleaned.length - entries.length };
}

/** Je id nur der neueste Stand aus der Datei. */
function newestById(entries) {
  return entries.reduce((map, entry) => {
    const known = map.get(entry.id);
    return known && known.updated >= entry.updated ? map : new Map(map).set(entry.id, entry);
  }, new Map());
}

/**
 * Zusammenführen per id: Neues kommt dazu, ein neuerer Stand (updated) ersetzt den alten.
 * @param {number | null} [addedAt] nur wenn der Abgleich läuft: Was hier fehlt, zählt als gerade geändert. Sonst nimmt eine
 *   frühere Löschung es gleich wieder weg.
 * @returns {{ toWrite: object[], added: number, updated: number, unchanged: number }}
 */
export function mergeEntries(local, incoming, addedAt = null) {
  const localById = new Map(local.map((entry) => [entry.id, entry]));
  const candidates = [...newestById(incoming).values()];
  const isNew = (entry) => !localById.has(entry.id);
  const isNewer = (entry) => !isNew(entry) && entry.updated > localById.get(entry.id).updated;
  const renew = (entry) => (addedAt !== null && isNew(entry) ? { ...entry, updated: nextUpdated(entry.updated + 1, addedAt) } : entry);
  const toWrite = candidates.filter((entry) => isNew(entry) || isNewer(entry)).map(renew);
  const added = toWrite.filter(isNew).length;
  return { toWrite, added, updated: toWrite.length - added, unchanged: candidates.length - toWrite.length };
}

const sameSettings = (a, b) => JSON.stringify(mergeSettings(a)) === JSON.stringify(mergeSettings(b));

/** Einstellungen aus der Datei nur übernehmen, wenn hier noch nichts angepasst wurde und sie gültig sind. */
export function adoptSettings(local, incoming) {
  if (!incoming || validateSettings(mergeSettings(incoming)).length > 0) return false;
  return sameSettings(local, DEFAULT_SETTINGS) && !sameSettings(incoming, DEFAULT_SETTINGS);
}

/**
 * Text der Erinnerung an die Sicherung oder null. Die Daten liegen nur auf dem Gerät, darum lohnt sie sich ab ein paar Einträgen.
 * @param {{ entries: object[], lastBackup: number, snoozedUntil: number, now: number }} status Zeitpunkte in ms, 0 = noch nie
 */
export function backupReminder({ entries, lastBackup, snoozedUntil, now }) {
  if (entries.length < REMIND_FROM_ENTRIES || now < snoozedUntil) return null;
  if (!lastBackup) {
    const oldest = Math.min(...entries.map((entry) => entry.created));
    return now - oldest >= WEEK_MS ? 'Du hast deine Einträge noch nie gesichert.' : null;
  }
  const weeks = Math.floor((now - lastBackup) / WEEK_MS);
  return weeks >= REMIND_AFTER_WEEKS ? `Deine letzte Sicherung ist ${weeks} Wochen her.` : null;
}

/** Kurze Zeilen für das Ergebnis-Fenster nach dem Import. */
export function importSummary({ added, updated, unchanged, invalid, settingsAdopted }) {
  const total = added + updated + unchanged;
  const head = total === 0 ? 'Die Sicherung enthält keine Einträge.'
    : added + updated === 0 ? `Alles war schon auf dem neuesten Stand (${unchanged} ${unchanged === 1 ? 'Eintrag' : 'Einträge'}).`
      : `Neu: ${added} · Aktualisiert: ${updated} · Schon aktuell: ${unchanged}`;
  return [
    head,
    invalid > 0 ? `Übersprungen, weil ungültig: ${invalid}` : null,
    settingsAdopted ? 'Einstellungen übernommen (Abi-Datum, Stunden, Fächer).' : null,
  ].filter(Boolean);
}
