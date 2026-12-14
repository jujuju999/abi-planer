// Datenmodell, Validierung und Speicher.
// Speicher: IndexedDB, Fallback localStorage. Beide Varianten haben dieselbe Schnittstelle.

import { isISODate, isTime } from './parser.js';

// Zeitraum für "alle Einträge" (Prüfungen, Export): weiter als jedes realistische Datum.
export const ALL_FROM = '1900-01-01';
export const ALL_TO = '2999-12-31';

export const KINDS = Object.freeze(['lernen', 'klausur', 'termin', 'aufgabe', 'belohnung']);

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
  { id: 'sonstiges', name: 'Sonstiges', color: '#8C8C8C' },
].map(Object.freeze));

export const DEFAULT_SETTINGS = Object.freeze({
  abiDate: '2027-03-01',
  dayStart: 7,
  dayEnd: 22,
  subjects: DEFAULT_SUBJECTS,
});

const DB_NAME = 'abi-planer';
const DB_VERSION = 1;
const LS_ENTRIES = 'abi-planer.entries';
const LS_SETTINGS = 'abi-planer.settings';

// ---------- Modell ----------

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
    subject: 'sonstiges',
    kind: 'aufgabe',
    time: '',
    dur: 0,
    prio: false,
    done: false,
    note: '',
    ...fields,
    created: now,
    updated: now,
  });
}

/** Geänderte Kopie eines Eintrags. `id` und `created` bleiben erhalten. */
export function updateEntry(entry, changes, now = Date.now()) {
  return assertValid({ ...entry, ...changes, id: entry.id, created: entry.created, updated: now });
}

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
    async putEntry(entry) {
      assertValid(entry);
      writeEntries([...readEntries().filter((e) => e.id !== entry.id), entry]);
      return entry;
    },
    async putEntries(entries) {
      entries.forEach(assertValid);
      const ids = new Set(entries.map((e) => e.id));
      writeEntries([...readEntries().filter((e) => !ids.has(e.id)), ...entries]);
      return entries;
    },
    async deleteEntry(id) {
      writeEntries(readEntries().filter((e) => e.id !== id));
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

function openIdb(indexedDB, name) {
  const request = indexedDB.open(name, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('entries')) {
      db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
    }
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
  };
  return promisify(request);
}

function createIdbStore(db) {
  // Öffnet eine neuere App-Version die Datenbank, gibt diese Verbindung sie frei.
  db.onversionchange = () => db.close();

  const read = (name) => db.transaction(name, 'readonly').objectStore(name);
  const write = async (name, operation) => {
    const tx = db.transaction(name, 'readwrite');
    operation(tx.objectStore(name));
    await transactionDone(tx);
  };

  return {
    kind: 'IndexedDB',
    async getEntries(from, to) {
      const entries = await promisify(read('entries').index('date').getAll(IDBKeyRange.bound(from, to)));
      return entries.sort(byDateAndTime);
    },
    async putEntry(entry) {
      assertValid(entry);
      await write('entries', (store) => store.put(entry));
      return entry;
    },
    /** Alle in einer Transaktion: entweder alles gespeichert oder nichts. */
    async putEntries(entries) {
      entries.forEach(assertValid);
      await write('entries', (store) => entries.forEach((entry) => store.put(entry)));
      return entries;
    },
    async deleteEntry(id) {
      await write('entries', (store) => store.delete(id));
    },
    async getSettings() {
      return mergeSettings(await promisify(read('settings').get('main')));
    },
    async putSettings(settings) {
      await write('settings', (store) => store.put(settings, 'main'));
      return settings;
    },
    close() {
      db.close();
    },
  };
}

/** IndexedDB-Speicher unter einem bestimmten Namen (Tests nutzen einen eigenen). */
export async function openIdbStore(name = DB_NAME) {
  if (!globalThis.indexedDB) throw new Error('IndexedDB nicht verfügbar');
  return createIdbStore(await openIdb(globalThis.indexedDB, name));
}

/** Öffnet IndexedDB; schlägt das fehl, wird localStorage verwendet. */
export async function openStore() {
  try {
    return await openIdbStore();
  } catch (error) {
    return { ...createLocalStore(globalThis.localStorage), fallbackReason: String(error) };
  }
}
