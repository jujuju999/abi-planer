// Abgleich mit den anderen Geräten: hochladen, was vorgemerkt ist, und Neues holen. Läuft im Hintergrund.
// Die Daten liegen immer zuerst auf dem Gerät; ohne Verbindung geht alles weiter und wird später nachgeholt.

import { ALL_FROM, ALL_TO, validateEntry, validateSettings } from './db.js';
import { createCode, decryptItem, deriveKeys, encryptItem, parseCode } from './sync-crypto.js';
import { SETTINGS_ID, duplicateIds, pickRemote } from './sync-rules.js';

const BATCH = 200;
const PUSH_DELAY_MS = 1500;
const PULL_EVERY_MS = 30 * 1000;
const FAILED_TEXT = 'Der Abgleich klappt gerade nicht. Deine Änderungen sind hier gespeichert.';
const ENDED_TEXT = 'Der Abgleich wurde auf einem anderen Gerät beendet. Deine Einträge sind noch hier.';

const allEntries = (store) => store.getEntries(ALL_FROM, ALL_TO);
const isVisible = () => document.visibilityState === 'visible';

// ---------- Ein Durchgang ----------

/** Etwas Vorgemerktes verschlüsselt zum Hochladen; null, wenn es den Eintrag inzwischen nicht mehr gibt. */
async function packItem({ id, updated, deleted }, { key, entries, settings }) {
  if (deleted) return { id, updated, deleted };
  if (id === SETTINGS_ID) return { id, updated, deleted, payload: await encryptItem(key, { id, updated, data: settings }) };
  const entry = entries.get(id);
  if (!entry) return null;
  return { id, updated: entry.updated, deleted, payload: await encryptItem(key, { id, updated: entry.updated, data: entry }) };
}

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
async function exchange({ store, planner, call }, { space, key }) {
  const waiting = (await store.getPending()).slice(0, BATCH);
  const entries = new Map((await allEntries(store)).map((entry) => [entry.id, entry]));
  const settings = await store.getSettings();
  const packed = await Promise.all(waiting.map((item) => packItem(item, { key, entries, settings })));
  const after = (await store.getSync('rev')) ?? 0;
  const { rev, items } = await call('planner_sync', { p_space: space, p_after: after, p_items: packed.filter(Boolean) });
  const remote = await Promise.all(items.map(async (item) => ({ ...item, data: item.deleted ? null : await decryptItem(key, item) })));
  if (remote.length > 0) await planner.applyRemote((target) => adopt(target, remote));
  await store.settle(waiting.map((item, i) => packed[i] ?? item));
  await store.putSync({ rev, lastSync: Date.now() });
  return waiting.length === BATCH;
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

  async function run() {
    if (!(await loadConnection())) return report({ state: 'off' });
    report({ state: 'busy', at: (await store.getSync('lastSync')) ?? 0 });
    try {
      let isMore = true;
      while (isMore) {
        isStale = false;
        isMore = (await exchange({ store, planner, call }, connection)) || isStale;
      }
      report({ state: 'ok', at: Date.now() });
    } catch (error) {
      const message = error.code === 'planner_unknown_space' ? ENDED_TEXT : error.message || FAILED_TEXT;
      report({ state: error.code === 'offline' ? 'offline' : 'error', message });
      throw error;
    }
  }

  /** Nie zwei Durchgänge gleichzeitig; kommt währenddessen etwas dazu, folgt gleich noch einer. */
  function now() {
    clearTimeout(timer);
    timer = 0;
    if (running) isStale = true;
    else running = run().finally(() => { running = null; });
    return running;
  }

  /** Im Hintergrund: Fehler stehen im Stand, die Einstellungen und der Hinweis über der Ansicht zeigen sie. */
  const quietly = () => { now().catch(() => undefined); };

  function soon() {
    clearTimeout(timer);
    timer = setTimeout(quietly, PUSH_DELAY_MS);
  }

  /** Erster Abgleich: Alles von hier wird hochgeladen, frühere Löschungen zählen nicht. So geht auf keinem Gerät etwas verloren. */
  async function begin(code) {
    const entries = await allEntries(store);
    await store.beginSync({ code, items: entries.map(({ id, updated }) => ({ id, updated, deleted: false })) });
  }

  async function createSpace() {
    const code = createCode();
    await call('planner_create', { p_space: (await deriveKeys(code)).space });
    await begin(code);
    await planner.saveSettings(await store.getSettings()); // die Einstellungen kommen von diesem Gerät
    await now();
  }

  async function join(text) {
    const code = parseCode(text);
    if (!code) throw new Error('Der Code hat 26 Zeichen. Prüf ihn noch einmal.');
    await call('planner_sync', { p_space: (await deriveKeys(code)).space, p_after: 0, p_items: [] }); // gibt es ihn?
    await begin(code);
    await now();
    const doubles = duplicateIds(await allEntries(store));
    if (doubles.length === 0) return;
    await planner.tidyUp({ remove: doubles });
    await now();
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
