// Datenschicht der App: hält Einträge und Einstellungen aktuell, speichert Änderungen in einem Schritt,
// merkt sich die letzte Gegenänderung (Rückgängig) und gleicht sich mit anderen offenen Fenstern ab.

import { ALL_FROM, ALL_TO, updateEntry } from './db.js';

/** Aufträge der Reihe nach ausführen, damit sich zwei schnelle Änderungen nicht überholen. */
function createQueue() {
  let last = Promise.resolve();
  return (work) => {
    const result = last.then(work);
    last = result.catch(() => undefined); // den Fehler meldet `result`; der nächste Auftrag läuft trotzdem
    return result;
  };
}

/** Alles neu lesen und melden, wenn sich etwas geändert hat. */
function createReader(store, onChange) {
  let known = '';
  return async () => {
    const [entries, settings] = await Promise.all([store.getEntries(ALL_FROM, ALL_TO), store.getSettings()]);
    const snapshot = JSON.stringify([entries, settings]);
    if (snapshot === known) return;
    known = snapshot;
    onChange({ entries, settings });
  };
}

/**
 * @param {{ store: object, onChange: (data: { entries: object[], settings: object }) => void,
 *   onError: (error: Error) => void, channel?: object | null }} options
 * onError: Fehler beim Abgleich im Hintergrund. channel: BroadcastChannel (oder Attrappe) zu den anderen Fenstern der App.
 */
export async function createPlanner({ store, onChange, onError, channel = null }) {
  const enqueue = createQueue();
  const refresh = createReader(store, onChange);
  let undoable = null;

  async function publish() {
    channel?.postMessage('changed');
    await refresh();
  }

  async function applyChange(change) {
    undoable = await store.apply(change);
    await publish();
  }

  /** @param {{ put?: object[], remove?: string[] }} change */
  const commit = (change) => enqueue(() => applyChange(change));

  /**
   * Ändert Felder am gespeicherten Stand, damit eine alte Kopie im Fenster nichts Neueres überschreibt.
   * @param {{ entry: object, changes: object }[]} edits
   */
  const updateAll = (edits) => enqueue(async () => {
    const stored = await Promise.all(edits.map(({ entry }) => store.getEntry(entry.id)));
    await applyChange({ put: edits.map(({ entry, changes }, i) => updateEntry(stored[i] ?? entry, changes)) });
  });
  const update = (entry, changes) => updateAll([{ entry, changes }]);

  /** Letzte Änderung zurücknehmen. Auch das ist eine Änderung und bekommt den aktuellen Zeitpunkt. */
  const undo = () => enqueue(async () => {
    if (!undoable) return false;
    const { put, remove } = undoable;
    undoable = null;
    const updated = Date.now();
    await store.apply({ put: put.map((entry) => ({ ...entry, updated })), remove });
    await publish();
    return true;
  });

  const saveSettings = (settings) => enqueue(async () => {
    await store.putSettings(settings);
    await publish();
  });

  const reload = () => enqueue(refresh);

  channel?.addEventListener('message', () => reload().catch(onError));
  await reload();
  return { commit, update, updateAll, undo, saveSettings, reload };
}
