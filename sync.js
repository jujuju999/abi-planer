// Abgleich mit den anderen Geräten: hochladen, was vorgemerkt ist, und Neues holen. Läuft im Hintergrund.
// Die Daten liegen immer zuerst auf dem Gerät; ohne Verbindung geht alles weiter und wird später nachgeholt.

import { toISODate } from './dates.js';
import { ALL_FROM, ALL_TO, validateEntry, validateSettings } from './db.js';
import { createCode, decryptItem, deriveKeys, encryptItem, parseCode } from './sync-crypto.js';
import { SETTINGS_ID, duplicateIds, pickRemote, stampOf } from './sync-rules.js';
import { widgetEntries } from './widget-feed.js';

const BATCH = 200;
const MAX_BYTES = 74900; // je Eintrag; verschlüsselt sind das knapp 100000 Zeichen, die Grenze der Datenbank (supabase/schema.sql)
const PUSH_DELAY_MS = 1500;
const PULL_EVERY_MS = 30 * 1000;
const FAILED_TEXT = 'Der Abgleich klappt gerade nicht. Deine Änderungen sind hier gespeichert.';
const ENDED_TEXT = 'Der Abgleich wurde auf einem anderen Gerät beendet. Deine Einträge sind noch hier.';
const WIDGET_TEXT = 'Das Widget bekommt gerade keine neuen Aufgaben. Der Abgleich deiner Geräte läuft weiter.';
/** Daran scheitert auch der Abgleich selbst: Der nächste Durchgang meldet es. */
const SYNC_CODES = Object.freeze(['offline', 'planner_unknown_space']);

const allEntries = (store) => store.getEntries(ALL_FROM, ALL_TO);
const isVisible = () => document.visibilityState === 'visible';

/** Verständlich sind nur die eigenen Meldungen (sync-server.js); was der Browser meldet, ist meist Englisch. */
function reasonOf(error) {
  if (error.code === 'planner_unknown_space') return ENDED_TEXT;
  return error.name === 'SyncError' ? error.message : FAILED_TEXT;
}

// ---------- Ein Durchgang ----------

const isTooLong = (entry) => new TextEncoder().encode(JSON.stringify(entry)).length > MAX_BYTES;

/**
 * Was noch hochgeladen werden muss. Ein riesiger Eintrag passt nicht in die Datenbank: Er bleibt vorgemerkt und hält die anderen nicht auf.
 * Erst das Vorgemerkte lesen, dann die Einträge: Sonst fehlt der Inhalt zu etwas, das gerade dazukam.
 */
async function readWaiting(store) {
  const pending = await store.getPending();
  const entries = new Map((await allEntries(store)).map((entry) => [entry.id, entry]));
  const tooLong = pending.map(({ id }) => entries.get(id)).filter((entry) => entry && isTooLong(entry));
  return { entries, tooLong, waiting: pending.filter(({ id }) => !tooLong.some((entry) => entry.id === id)) };
}

/** Etwas Vorgemerktes verschlüsselt zum Hochladen; null, wenn es den Eintrag inzwischen nicht mehr gibt. */
async function packItem({ id, updated, deleted }, { key, entries, settings }) {
  const pack = async (data, stamp) => ({ id, updated: stamp, deleted: false, payload: await encryptItem(key, { id, updated: stamp, data }) });
  if (deleted) return pack(null, stampOf(updated));
  if (id === SETTINGS_ID) return pack(settings, updated);
  const entry = entries.get(id);
  return entry ? pack({ ...entry, updated: stampOf(entry.updated) }, stampOf(entry.updated)) : null;
}

/**
 * Entschlüsselt, was von den anderen Geräten kommt. Eine Löschung ist verschlüsseltes "nichts": So kann nur löschen, wer den Code hat.
 * Was die Datenbank selbst als gelöscht meldet, zählt nicht.
 */
const unpackItems = (items, key) => Promise.all(items.filter(({ payload }) => payload).map(async ({ id, updated, payload }) => {
  const data = await decryptItem(key, { id, updated, payload });
  return { id, updated, data, deleted: data === null };
}));

/** Änderungen der anderen Geräte speichern. @returns {Promise<string[]>} ids von allem, was sich hier geändert hat */
async function adopt(store, remote) {
  const local = new Map((await allEntries(store)).map(({ id, updated }) => [id, updated]));
  local.set(SETTINGS_ID, (await store.getSync('settingsUpdated')) ?? 0);
  const pending = new Map((await store.getPending()).map(({ id, updated }) => [id, updated]));
  const { newer, put, remove, settings } = pickRemote(remote, local, pending);
  const valid = put.filter((entry) => validateEntry(entry).length === 0);
  if (valid.length + remove.length > 0) await store.apply({ put: valid, remove }, { isRemote: true });
  if (settings && validateSettings(settings.data).length === 0) await store.putSettings(settings.data, { remoteUpdated: settings.updated });
  await store.settle(newer);
  return newer.map(({ id }) => id);
}

/** @returns {Promise<boolean>} true, wenn danach noch mehr zum Hochladen wartet */
async function exchange({ store, planner, call }, { code, space, key }) {
  const { entries, waiting } = await readWaiting(store);
  const batch = waiting.slice(0, BATCH);
  const settings = await store.getSettings();
  const packed = await Promise.all(batch.map((item) => packItem(item, { key, entries, settings })));
  const after = (await store.getSync('rev')) ?? 0;
  const { rev, items } = await call('planner_sync', { p_space: space, p_after: after, p_items: packed.filter(Boolean) });
  if ((await store.getSync('code')) !== code) return false; // inzwischen beendet oder neu verbunden: Dieser Stand gilt nicht mehr
  const remote = await unpackItems(items, key);
  if (remote.length > 0) await planner.applyRemote((target) => adopt(target, remote));
  await store.settle(batch.map((item, i) => packed[i] ?? item));
  await store.putSync({ rev, lastSync: Date.now() });
  return waiting.length > BATCH;
}

/** Nach dem ersten Abgleich: Was auf zwei Geräten einzeln angelegt wurde, nur einmal behalten. @returns {Promise<boolean>} true, wenn etwas wegfiel */
async function mergeTwins({ store, planner }) {
  const [twins, rev] = [await store.getSync('twins'), await store.getSync('rev')];
  if (!twins || rev === undefined) return false; // `rev` gibt es erst, wenn die Einträge der anderen Geräte da sind
  const entries = await allEntries(store);
  const among = (ids) => entries.filter(({ id }) => ids.includes(id));
  const doubles = duplicateIds(among(twins.here), among(twins.there));
  if (doubles.length > 0) await planner.tidyUp({ remove: doubles });
  await store.putSync({ twins: null });
  return doubles.length > 0;
}

// ---------- Verbindung und Zeitplan ----------

/**
 * @param {{ store: object, planner: object, call: (name: string, body: object) => Promise<object|null> }} options
 * Der Stand (`subscribe`): { state: 'off' | 'busy' | 'ok' | 'offline' | 'error', message: string, at: number } mit dem
 * Zeitpunkt des letzten Abgleichs in `at`.
 */
export function createSync({ store, planner, call }) {
  const listeners = new Set();
  let status = { state: 'off', message: '', at: 0 };
  let connection = null;
  let running = null;
  let isStale = false;
  let timer = 0;
  let widgetKnows = ''; // zuletzt ans Widget geschickt; leer nach jedem Start, dann geht die Liste einmal sicher raus

  function report(changes) {
    status = { ...status, message: '', ...changes };
    listeners.forEach((listener) => listener(status));
  }

  /** Der Code liegt im Speicher: So merken auch andere Fenster, dass verbunden oder beendet wurde. */
  async function loadConnection() {
    const code = (await store.getSync('code')) ?? null;
    if (code !== (connection?.code ?? null)) connection = code && { code, ...(await deriveKeys(code)) };
    return connection;
  }

  /**
   * Titel und Zeiten der nächsten Tage lesbar für das Widget hochladen, wenn sich daran etwas geändert hat.
   * @returns {Promise<string>} Hinweis, wenn nur das nicht klappt, sonst ''
   */
  async function updateWidget({ space }) {
    const entries = widgetEntries(await allEntries(store), toISODate(new Date()));
    const list = JSON.stringify([space, entries]);
    if (list === widgetKnows) return '';
    try {
      // false: Gerade schreibt noch ein anderer Abgleich. Der nächste Durchgang versucht es wieder.
      if (await call('planner_widget_put', { p_space: space, p_entries: entries })) widgetKnows = list;
      return '';
    } catch (error) {
      if (SYNC_CODES.includes(error.code)) throw error;
      return WIDGET_TEXT;
    }
  }

  /** Stand nach einem gelungenen Durchgang */
  async function reportDone(widgetProblem) {
    const { tooLong } = await readWaiting(store);
    const problem = tooLong.length > 0 ? `„${tooLong[0].title}“ ist zu lang für den Abgleich. Kürze die Notiz.` : widgetProblem;
    report({ state: problem ? 'error' : 'ok', at: Date.now(), message: problem });
  }

  async function run() {
    let current = await loadConnection();
    if (!current) return report({ state: 'off' });
    report({ state: 'busy', at: (await store.getSync('lastSync')) ?? 0 });
    try {
      let isMore = true;
      while (current && isMore) {
        isMore = (await exchange({ store, planner, call }, current)) || (await mergeTwins({ store, planner }));
        current = await loadConnection(); // vielleicht wurde hier inzwischen beendet oder anders verbunden
      }
      const widgetProblem = current ? await updateWidget(current) : '';
      return (await loadConnection()) ? await reportDone(widgetProblem) : report({ state: 'off', at: 0 });
    } catch (error) {
      if (!(await loadConnection())) return report({ state: 'off', at: 0 });
      report({ state: error.code === 'offline' ? 'offline' : 'error', message: reasonOf(error) });
      throw error;
    }
  }

  /** Durchgänge nacheinander, bis nichts mehr dazukommt; auch nach einem gescheiterten. Es zählt, wie der letzte ausging. */
  async function runAll() {
    let failure = null;
    while (isStale) {
      isStale = false;
      failure = await run().then(() => null, (error) => error);
    }
    running = null; // direkt nach der letzten Prüfung: So geht kein Aufruf dazwischen verloren
    if (failure) throw failure;
  }

  /** Nie zwei Durchgänge gleichzeitig; kommt währenddessen etwas dazu, folgt gleich noch einer. */
  function now() {
    clearTimeout(timer);
    timer = 0;
    isStale = true;
    running ??= runAll();
    return running;
  }

  /** Im Hintergrund: Fehler stehen im Stand, die Einstellungen und der Hinweis über der Ansicht zeigen sie. */
  const quietly = () => { now().catch(() => undefined); };

  function soon() {
    clearTimeout(timer);
    timer = setTimeout(quietly, PUSH_DELAY_MS);
  }

  /**
   * Erster Abgleich: Alles von hier wird hochgeladen, frühere Löschungen zählen nicht. So geht auf keinem Gerät etwas verloren.
   * @param {string[]} there ids, die es auf den anderen Geräten schon gibt
   */
  async function begin(code, there = []) {
    const entries = await allEntries(store);
    const here = entries.map(({ id }) => id);
    await store.beginSync({
      code,
      items: entries.map(({ id, updated }) => ({ id, updated, deleted: false })),
      twins: { here: here.filter((id) => !there.includes(id)), there: there.filter((id) => !here.includes(id)) },
    });
  }

  /** Ab `begin` ist das Gerät verbunden. Klappt der erste Durchgang nicht, steht der Grund im Stand, und er wird nachgeholt. */
  async function createSpace() {
    // Bis zum Erfolg derselbe Code: Geht nur die Antwort verloren, belegt ein neuer Versuch keinen zweiten Platz in der Datenbank.
    const code = (await store.getSync('newCode')) ?? createCode();
    await store.putSync({ newCode: code });
    await call('planner_create', { p_space: (await deriveKeys(code)).space });
    await begin(code);
    await planner.saveSettings(await store.getSettings()); // die Einstellungen kommen von diesem Gerät
    await now().catch(() => undefined);
  }

  /** @returns {Promise<boolean>} false: verbunden, aber der erste Durchgang wird noch nachgeholt */
  async function join(text) {
    const code = parseCode(text);
    if (!code) throw new Error('Der Code hat 26 Zeichen. Prüf ihn noch einmal.');
    const { items } = await call('planner_sync', { p_space: (await deriveKeys(code)).space, p_after: 0, p_items: [] }); // gibt es ihn?
    await begin(code, items.map(({ id }) => id));
    return now().then(() => true, () => false);
  }

  /** Einträge bleiben auf dem Gerät. isEverywhere: auch die Kopie in der Datenbank löschen, damit enden alle Geräte. */
  async function leave({ isEverywhere }) {
    if (isEverywhere && (await loadConnection())) await call('planner_delete', { p_space: connection.space });
    await store.endSync();
    await loadConnection();
    report({ state: 'off', at: 0 });
  }

  function start() {
    quietly();
    setInterval(() => { if (isVisible()) quietly(); }, PULL_EVERY_MS);
    window.addEventListener('online', quietly);
    // Beim Verlassen gleich hochladen, was noch wartet; iOS hält die App kurz danach an.
    document.addEventListener('visibilitychange', () => { if (isVisible() || timer) quietly(); });
  }

  /** @returns {() => void} zum Abmelden */
  function subscribe(listener) {
    listeners.add(listener);
    listener(status);
    return () => listeners.delete(listener);
  }

  return { start, now, soon, createSpace, join, leave, subscribe, getCode: () => store.getSync('code') };
}
