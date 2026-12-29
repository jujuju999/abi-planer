// Datenmodell, Validierung und Speicher.
// Speicher: IndexedDB, Fallback localStorage. Beide Varianten haben dieselbe Schnittstelle.

import { isISODate, isTime } from './dates.js';
import { SETTINGS_ID, nextUpdated } from './sync-rules.js';

// Zeitraum für "alle Einträge" (Prüfungen, Export): weiter als jedes realistische Datum.
export const ALL_FROM = '1900-01-01';
export const ALL_TO = '2999-12-31';

export const KINDS = Object.freeze(['lernen', 'klausur', 'termin', 'aufgabe', 'belohnung']);

/** Fach für alles ohne erkanntes Schulfach. */
export const FALLBACK_SUBJECT_ID = 'sonstiges';

export const DEFAULT_SUBJECTS = Object.freeze([
  { id: 'deutsch', name: 'Deutsch (LK)', color: '#2F5D8C' },
  { id: 'englisch', name: 'Englisch (LK)', color: '#3C7A5A' },
  { id: 'erdkunde', name: 'Erdkunde (LK)', color: '#8A6A2F' },
  { id: 'mathe', name: 'Mathe', color: '#4B4E9E' },
  { id: 'chemie', name: 'Chemie', color: '#2E7F86' },
  { id: 'informatik', name: 'Informatik', color: '#5A5F66' },
  { id: 'geschichte', name: 'Geschichte', color: '#7A4E7A' },
  { id: 'sozialkunde', name: 'Sozialkunde', color: '#A0702A' },
  { id: 'biologie', name: 'Biologie', color: '#5E8A3A' },
  { id: FALLBACK_SUBJECT_ID, name: 'Sonstiges', color: '#8C8C8C' },
].map(Object.freeze));

export const DEFAULT_SETTINGS = Object.freeze({
  abiDate: '2027-01-13',
  dayStart: 7,
  dayEnd: 22,
  subjects: DEFAULT_SUBJECTS,
});

const DB_NAME = 'abi-planer';
const DB_VERSION = 2; // nie senken: Eine ältere App könnte die Datenbank auf den Geräten nicht mehr öffnen
const LS_ENTRIES = 'abi-planer.entries';
const LS_SETTINGS = 'abi-planer.settings';

// ---------- Modell ----------

/** Felder eines Eintrags laut Datenmodell (CLAUDE.md); nur sie kommen in den Speicher. */
const CONTENT_FIELDS = Object.freeze(['date', 'title', 'subject', 'kind', 'time', 'dur', 'prio', 'done', 'note']);
export const ENTRY_FIELDS = Object.freeze(['id', ...CONTENT_FIELDS, 'created', 'updated']);

export const pickFields = (source, fields) =>
  Object.fromEntries(fields.filter((key) => key in source).map((key) => [key, source[key]]));

function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Prüft einen Eintrag. Gibt eine Liste deutscher Fehlermeldungen zurück (leer = gültig). */
export function validateEntry(entry) {
  const errors = [];
  if (typeof entry.id !== 'string' || entry.id === '') errors.push('ID fehlt.');
  if (!isISODate(entry.date)) errors.push('Datum ist ungültig.');
  if (typeof entry.title !== 'string' || entry.title.trim() === '') errors.push('Titel fehlt.');
  if (typeof entry.subject !== 'string' || entry.subject === '') errors.push('Fach fehlt.');
  if (!KINDS.includes(entry.kind)) errors.push('Art ist ungültig.');
  if (entry.time !== '' && !isTime(entry.time)) errors.push('Uhrzeit ist ungültig.');
  if (!Number.isInteger(entry.dur) || entry.dur < 0) errors.push('Dauer ist ungültig.');
  if (typeof entry.prio !== 'boolean') errors.push('Wichtig muss ja oder nein sein.');
  if (typeof entry.done !== 'boolean') errors.push('Erledigt muss ja oder nein sein.');
  if (typeof entry.note !== 'string') errors.push('Notiz ist ungültig.');
  return errors;
}

function assertValid(entry) {
  const errors = validateEntry(entry);
  if (errors.length > 0) throw new Error(errors.join(' '));
  return entry;
}

/** Neuer Eintrag mit Standardwerten. Wirft bei ungültigen Feldern. */
export function createEntry(fields, now = Date.now()) {
  return assertValid({
    id: newId(),
    date: '',
    title: '',
    subject: FALLBACK_SUBJECT_ID,
    kind: 'aufgabe',
    time: '',
    dur: 0,
    prio: false,
    done: false,
    note: '',
    ...pickFields(fields, CONTENT_FIELDS),
    created: now,
    updated: now,
  });
}

/** Geänderte Kopie eines Eintrags. `id` und `created` bleiben erhalten, `updated` wird immer größer. */
export function updateEntry(entry, changes, now = Date.now()) {
  return assertValid({ ...entry, ...pickFields(changes, CONTENT_FIELDS), updated: nextUpdated(entry.updated, now) });
}

/** Nur die Felder aus `values`, die sich gegenüber `entry` geändert haben. */
export const changedFields = (entry, values) =>
  Object.fromEntries(Object.entries(values).filter(([key, value]) => entry[key] !== value));

export function mergeSettings(stored) {
  return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const RED_HUE_MAX = 15;
const RED_MIN_SATURATION = 0.4;
const RED_MIN_LIGHTNESS = 0.2;

/** Farbton (0–360), Sättigung und Helligkeit (0–1) einer #RRGGBB-Farbe. */
function hexToHsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  if (delta === 0) return { hue: 0, saturation: 0, lightness };
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (sector * 60 + 360) % 360, saturation, lightness };
}

/** Rot ist für Wichtiges reserviert: erkennt kräftige Rottöne, damit kein Fach rot wird. */
export function isReddish(hex) {
  if (!HEX_COLOR.test(hex)) return false;
  const { hue, saturation, lightness } = hexToHsl(hex);
  const redHue = hue <= RED_HUE_MAX || hue >= 360 - RED_HUE_MAX;
  return redHue && saturation >= RED_MIN_SATURATION && lightness >= RED_MIN_LIGHTNESS;
}

function validateSubject(subject) {
  const name = typeof subject.name === 'string' ? subject.name.trim() : '';
  if (name === '') return ['Ein Fach hat keinen Namen.'];
  if (!HEX_COLOR.test(subject.color)) return [`${name}: Farbe ist ungültig.`];
  if (isReddish(subject.color)) return [`${name}: Rot ist für Wichtiges reserviert, bitte eine andere Farbe wählen.`];
  return [];
}

const isHour = (value) => Number.isInteger(value) && value >= 0 && value <= 24;

/** Prüft die Einstellungen. Gibt eine Liste deutscher Fehlermeldungen zurück (leer = gültig). */
export function validateSettings(settings) {
  const errors = [];
  if (settings.abiDate !== '' && !isISODate(settings.abiDate)) errors.push('Abi-Datum ist ungültig.');
  if (!isHour(settings.dayStart) || !isHour(settings.dayEnd)) errors.push('Stunden müssen ganze Zahlen von 0 bis 24 sein.');
  else if (settings.dayStart >= settings.dayEnd) errors.push('Die Tagesansicht muss vor ihrem Ende beginnen.');
  if (!Array.isArray(settings.subjects) || settings.subjects.length === 0) return [...errors, 'Es gibt keine Fächer.'];
  return [...errors, ...settings.subjects.flatMap(validateSubject)];
}

/** Geänderte, geprüfte Kopie der Einstellungen. Wirft bei Fehlern. */
export function updateSettings(settings, changes) {
  const next = { ...settings, ...changes };
  const errors = validateSettings(next);
  if (errors.length > 0) throw new Error(errors.join(' '));
  return next;
}

const inRange = (from, to) => (entry) => entry.date >= from && entry.date <= to;
const byDateAndTime = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

/**
 * Eine Änderung speichert Einträge (`put`) und löscht andere per id (`remove`): entweder alles oder nichts.
 * @typedef {{ put?: object[], remove?: string[] }} Change
 */

/** Die Gegenänderung stellt her, was vor `put` im Speicher war. `previous` sind die alten Stände der betroffenen Einträge. */
function inverseOf(put, previous) {
  const known = new Set(previous.map((entry) => entry.id));
  return { put: previous, remove: put.map((entry) => entry.id).filter((id) => !known.has(id)) };
}

const touchedIds = (put, remove) => [...new Set([...put.map((entry) => entry.id), ...remove])];

// ---------- localStorage ----------

/** Speicher auf Basis eines Storage-Objekts (localStorage oder Test-Attrappe). */
export function createLocalStore(storage) {
  const readJson = (key, fallback) => {
    const raw = storage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  };
  const readEntries = () => readJson(LS_ENTRIES, []);
  const writeEntries = (entries) => storage.setItem(LS_ENTRIES, JSON.stringify(entries));

  return {
    kind: 'localStorage',
    async getEntries(from, to) {
      return readEntries().filter(inRange(from, to)).sort(byDateAndTime);
    },
    async getEntry(id) {
      return readEntries().find((entry) => entry.id === id) ?? null;
    },
    /** @param {Change} change @returns {Promise<Change>} die Gegenänderung */
    async apply({ put = [], remove = [] }) {
      put.forEach(assertValid);
      const ids = touchedIds(put, remove);
      const entries = readEntries();
      writeEntries([...entries.filter((entry) => !ids.includes(entry.id)), ...put]);
      return inverseOf(put, ids.map((id) => entries.find((entry) => entry.id === id)).filter(Boolean));
    },
    async getSettings() {
      return mergeSettings(readJson(LS_SETTINGS, null));
    },
    async putSettings(settings) {
      storage.setItem(LS_SETTINGS, JSON.stringify(settings));
      return settings;
    },
    close() {},
  };
}

// ---------- IndexedDB ----------

const promisify = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Schreibvorgänge gelten erst als gespeichert, wenn die Transaktion abgeschlossen ist. */
const transactionDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error ?? new Error('Speichern abgebrochen'));
});

async function openIdb(indexedDB, name) {
  const request = indexedDB.open(name, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('entries')) {
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
    }
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
    // Abgleich: was noch hochgeladen werden muss (auch Löschungen) und Code, Stand, Zeitpunkte, mögliche Doppelte
    if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('sync')) db.createObjectStore('sync');
  };
  const opened = await promisify(request);
  // Öffnet eine neuere App-Version die Datenbank, gibt diese Verbindung sie frei.
  opened.onversionchange = () => opened.close();
  return opened;
}

const isConnectionLost = (error) => error?.name === 'InvalidStateError' || /connection/iu.test(error?.message ?? '');

/** Verbindung zur Datenbank. War die App lange im Hintergrund, trennt iOS sie manchmal: dann einmal neu öffnen. */
async function connectIdb(indexedDB, name) {
  let db = await openIdb(indexedDB, name);
  return {
    close: () => db.close(),
    async run(operation) {
      try {
        return await operation(db);
      } catch (error) {
        if (!isConnectionLost(error)) throw error;
        db = await openIdb(indexedDB, name);
        return operation(db);
      }
    },
  };
}

/** Eine Änderung zum Hochladen vormerken, in derselben Transaktion wie die Änderung selbst. */
function notePending(pending, entries, { put, remove }) {
  put.forEach(({ id, updated }) => pending.put({ id, updated, deleted: false }));
  remove.forEach((id) => {
    const request = entries.get(id);
    request.onsuccess = () => { if (request.result) pending.put({ id, updated: nextUpdated(request.result.updated), deleted: true }); };
  });
}

/** Der Teil des Speichers, den nur der Abgleich braucht (sync.js). */
function createSyncStore({ run, read }) {
  const write = (names, operation) => run((db) => {
    const tx = db.transaction(names, 'readwrite');
    operation(...names.map((name) => tx.objectStore(name)));
    return transactionDone(tx);
  });
  return {
    getSync: (name) => read('sync', (store) => store.get(name)),
    putSync: (values) => write(['sync'], (sync) => Object.entries(values).forEach(([name, value]) => sync.put(value, name))),
    getPending: () => read('pending', (store) => store.getAll()),
    /** Verbinden: `items` wird vollständig hochgeladen, Vorgemerktes von früher zählt nicht mehr. */
    beginSync: ({ code, items, twins }) => write(['pending', 'sync'], (pending, sync) => {
      pending.clear();
      items.forEach((item) => pending.put(item));
      sync.clear();
      sync.put(code, 'code');
      sync.put(twins, 'twins');
    }),
    endSync: () => write(['pending', 'sync'], (pending, sync) => { pending.clear(); sync.clear(); }),
    /** Erledigtes abhaken; wurde derselbe Eintrag inzwischen wieder geändert, bleibt er vorgemerkt. */
    settle: (items) => write(['pending'], (pending) => items.forEach(({ id, updated }) => {
      const request = pending.get(id);
      request.onsuccess = () => { if (request.result?.updated <= updated) pending.delete(id); };
    })),
  };
}

function createIdbStore({ run, close }) {
  const read = (name, operation) => run((db) => promisify(operation(db.transaction(name, 'readonly').objectStore(name))));

  return {
    ...createSyncStore({ run, read }),
    kind: 'IndexedDB',
    async getEntries(from, to) {
      const entries = await read('entries', (store) => store.index('date').getAll(IDBKeyRange.bound(from, to)));
      return entries.sort(byDateAndTime);
    },
    async getEntry(id) {
      return (await read('entries', (store) => store.get(id))) ?? null;
    },
    /** @param {Change} change isRemote: kommt vom Abgleich und wird nicht wieder hochgeladen. @returns {Promise<Change>} die Gegenänderung */
    async apply({ put = [], remove = [] }, { isRemote = false } = {}) {
      put.forEach(assertValid);
      const previous = await run(async (db) => {
        const tx = db.transaction(['entries', 'pending'], 'readwrite');
        const store = tx.objectStore('entries');
        // Anfragen laufen der Reihe nach: Das Lesen sieht den alten Stand, obwohl das Schreiben sofort folgt.
        const reads = touchedIds(put, remove).map((id) => promisify(store.get(id)));
        if (!isRemote) notePending(tx.objectStore('pending'), store, { put, remove });
        put.forEach((entry) => store.put(entry));
        remove.forEach((id) => store.delete(id));
        const [stored] = await Promise.all([Promise.all(reads), transactionDone(tx)]);
        return stored.filter(Boolean);
      });
      return inverseOf(put, previous);
    },
    async getSettings() {
      return mergeSettings(await read('settings', (store) => store.get('main')));
    },
    /** remoteUpdated: Zeitpunkt der Änderung auf dem anderen Gerät, wenn sie vom Abgleich kommt. */
    async putSettings(settings, { remoteUpdated = 0 } = {}) {
      await run((db) => {
        const tx = db.transaction(['settings', 'pending', 'sync'], 'readwrite');
        const sync = tx.objectStore('sync');
        tx.objectStore('settings').put(settings, 'main');
        const request = sync.get('settingsUpdated');
        request.onsuccess = () => {
          const updated = remoteUpdated || nextUpdated(request.result);
          sync.put(updated, 'settingsUpdated');
          if (!remoteUpdated) tx.objectStore('pending').put({ id: SETTINGS_ID, updated, deleted: false });
        };
        return transactionDone(tx);
      });
      return settings;
    },
    close,
  };
}

/** IndexedDB-Speicher unter einem bestimmten Namen (Tests nutzen einen eigenen). */
export async function openIdbStore(name = DB_NAME) {
  if (!globalThis.indexedDB) throw new Error('IndexedDB nicht verfügbar');
  return createIdbStore(await connectIdb(globalThis.indexedDB, name));
}

/** Einträge, die im Ersatzspeicher entstanden sind, in den normalen Speicher holen (je id gewinnt der neuere Stand). */
export async function adoptFallback(store, spare) {
  const waiting = await spare.getEntries(ALL_FROM, ALL_TO);
  if (waiting.length === 0) return;
  const known = new Map((await store.getEntries(ALL_FROM, ALL_TO)).map((entry) => [entry.id, entry.updated]));
  await store.apply({ put: waiting.filter((entry) => !(known.get(entry.id) >= entry.updated)) });
  await spare.apply({ remove: waiting.map((entry) => entry.id) });
}

/** Öffnet IndexedDB; schlägt das fehl, wird localStorage verwendet (dann steht der Grund in `fallbackReason`). */
export async function openStore() {
  let store;
  try {
    store = await openIdbStore();
  } catch (error) {
    return { ...createLocalStore(globalThis.localStorage), fallbackReason: error.message };
  }
  try {
    await adoptFallback(store, createLocalStore(globalThis.localStorage));
  } catch {
    // Der Ersatzspeicher ist gesperrt oder unlesbar: Die Einträge bleiben dort und kommen beim nächsten Start dran.
  }
  return store;
}
