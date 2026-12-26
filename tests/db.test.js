// db.js: Datenmodell, Einstellungen, Speicher.

import * as db from '../db.js';
import { assertEqual, assertThrows, entryAt, fakeStorage, test } from './harness.js';

test('createEntry setzt Standardwerte und Zeitstempel', () => {
  const entry = db.createEntry({ date: '2027-01-10', title: 'Mathe Analysis' }, 1000);
  assertEqual(
    [entry.subject, entry.kind, entry.time, entry.dur, entry.prio, entry.done, entry.created, entry.updated],
    ['sonstiges', 'aufgabe', '', 0, false, false, 1000, 1000],
  );
});
test('createEntry und updateEntry übernehmen nur Felder aus dem Datenmodell', () => {
  const entry = db.createEntry({ date: '2027-01-10', title: 'x', source: 'x am 10.1.', index: 0 }, 1000);
  assertEqual(Object.keys(entry).sort(), [...db.ENTRY_FIELDS].sort());
  assertEqual('repeat' in db.updateEntry(entry, { repeat: 'week', title: 'y' }, 2000), false);
  assertEqual(db.createEntry(entry).id === entry.id, false, 'eine Kopie ist ein eigener Eintrag');
});
test('createEntry lehnt ungültige Art, Uhrzeit und leeren Titel ab', () => {
  assertThrows(() => db.createEntry({ date: '2027-01-10', title: 'x', kind: 'party' }));
  assertThrows(() => db.createEntry({ date: '2027-01-10', title: 'x', time: '25:00' }));
  assertThrows(() => db.createEntry({ date: '2027-01-10', title: '   ' }));
});
test('updateEntry gibt eine neue Kopie zurück und lässt das Original unverändert', () => {
  const original = db.createEntry({ date: '2027-01-10', title: 'Vokabeln' }, 1000);
  const changed = db.updateEntry(original, { done: true, id: 'fremd' }, 2000);
  assertEqual([original.done, changed.done, changed.id === original.id, changed.updated], [false, true, true, 2000]);
});
test('Standardfächer: 10 Stück, keines rot', () => {
  assertEqual(db.DEFAULT_SUBJECTS.length, 10);
  assertEqual(db.DEFAULT_SUBJECTS.filter((s) => db.isReddish(s.color)).map((s) => s.name), []);
});
test('isReddish erkennt Rottöne, aber nicht Braun, Lila oder Grau', () => {
  assertEqual(['#C0392B', '#E0525A', '#B3261E', '#FF0000'].map(db.isReddish), [true, true, true, true]);
  assertEqual(['#8C8C8C', '#A0702A', '#7A4E7A', '#2F5D8C', '#3a1f1f'].map(db.isReddish), [false, false, false, false, false]);
});
test('validateSettings: Standard ist gültig, Fehler werden auf Deutsch gemeldet', () => {
  assertEqual(db.validateSettings(db.DEFAULT_SETTINGS), []);
  const broken = {
    ...db.DEFAULT_SETTINGS,
    abiDate: '2027-02-30',
    dayStart: 22,
    dayEnd: 7,
    subjects: [{ id: 'mathe', name: '  ', color: '#4B4E9E' }, { id: 'chemie', name: 'Chemie', color: 'blau' }, { id: 'bio', name: 'Bio', color: '#C0392B' }],
  };
  assertEqual(db.validateSettings(broken), [
    'Abi-Datum ist ungültig.',
    'Die Tagesansicht muss vor ihrem Ende beginnen.',
    'Ein Fach hat keinen Namen.',
    'Chemie: Farbe ist ungültig.',
    'Bio: Rot ist für Wichtiges reserviert, bitte eine andere Farbe wählen.',
  ]);
  assertEqual(db.validateSettings({ ...db.DEFAULT_SETTINGS, dayStart: 6.5, dayEnd: 25 }), ['Stunden müssen ganze Zahlen von 0 bis 24 sein.']);
});
test('updateSettings gibt eine geprüfte Kopie zurück und wirft bei Fehlern', () => {
  const changed = db.updateSettings(db.DEFAULT_SETTINGS, { abiDate: '2027-04-12', dayStart: 8 });
  assertEqual([changed.abiDate, changed.dayStart, changed.dayEnd, db.DEFAULT_SETTINGS.abiDate], ['2027-04-12', 8, 22, '2027-03-01']);
  let message = '';
  try { db.updateSettings(db.DEFAULT_SETTINGS, { abiDate: '2027-13-01' }); } catch (error) { message = error.message; }
  assertEqual(message, 'Abi-Datum ist ungültig.');
});
test('LocalStore speichert, filtert nach Zeitraum und sortiert nach Datum/Uhrzeit', async () => {
  const store = db.createLocalStore(fakeStorage());
  const a = db.createEntry({ date: '2027-01-11', title: 'B', time: '10:00' });
  const b = db.createEntry({ date: '2027-01-11', title: 'A', time: '08:00' });
  const c = db.createEntry({ date: '2027-02-01', title: 'C' });
  await store.apply({ put: [a, b, c] });
  const january = await store.getEntries('2027-01-01', '2027-01-31');
  assertEqual(january.map((e) => e.title), ['A', 'B']);
  await store.apply({ remove: [b.id] });
  assertEqual((await store.getEntries('2027-01-01', '2027-12-31')).map((e) => e.title), ['B', 'C']);
});
test('LocalStore liefert Standardeinstellungen, wenn nichts gespeichert ist', async () => {
  const store = db.createLocalStore(fakeStorage());
  const settings = await store.getSettings();
  assertEqual([settings.abiDate, settings.dayStart, settings.dayEnd], ['2027-03-01', 7, 22]);
});

// ---------- db.js: IndexedDB (echte Datenbank, eigener Test-Name) ----------
const deleteDatabase = (name) => new Promise((resolve, reject) => {
  const request = indexedDB.deleteDatabase(name);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
  request.onblocked = () => resolve();
});

test('IndexedDB speichert, überschreibt, filtert, löscht und merkt sich Einstellungen', async () => {
  const name = 'abi-planer-test';
  await deleteDatabase(name);
  const store = await db.openIdbStore(name);
  try {
    const a = db.createEntry({ date: '2027-01-11', title: 'B', time: '10:00' });
    const b = db.createEntry({ date: '2027-01-11', title: 'A', time: '08:00' });
    const c = db.createEntry({ date: '2027-02-01', title: 'C' });
    await store.apply({ put: [a, b, c] });
    await store.apply({ put: [db.updateEntry(a, { done: true })] });
    const january = await store.getEntries('2027-01-01', '2027-01-31');
    assertEqual(january.map((e) => [e.title, e.done]), [['A', false], ['B', true]]);
    await store.apply({ remove: [b.id] });
    assertEqual((await store.getEntries('2027-01-01', '2027-12-31')).map((e) => e.title), ['B', 'C']);
    await store.putSettings({ ...(await store.getSettings()), dayStart: 6 });
    assertEqual((await store.getSettings()).dayStart, 6);
  } finally {
    store.close();
    await deleteDatabase(name);
  }
});

test('validateSettings: leeres Abi-Datum ist erlaubt (dann Button "Abi-Datum eintragen")', () => {
  assertEqual(db.validateSettings({ ...db.DEFAULT_SETTINGS, abiDate: '' }), []);
});

const ALL = ['2027-01-01', '2027-12-31'];
const titlesOf = async (store) => (await store.getEntries(...ALL)).map((e) => e.title);

/** Gleicher Ablauf für beide Speicher: ändern, Gegenänderung bekommen, zurücknehmen. */
async function checkApply(store) {
  const a = entryAt({ id: 'a', title: 'A' }, 1);
  const b = entryAt({ id: 'b', title: 'B', date: '2027-01-12' }, 1);
  assertEqual(await store.apply({ put: [a, b] }), { put: [], remove: ['a', 'b'] }, 'Neues zurücknehmen heißt löschen');
  const undo = await store.apply({ put: [{ ...a, title: 'Neu' }], remove: ['b', 'gibt-es-nicht'] });
  assertEqual(await titlesOf(store), ['Neu']);
  assertEqual(undo, { put: [a, b], remove: [] });
  await store.apply(undo);
  assertEqual(await titlesOf(store), ['A', 'B']);
  assertEqual([(await store.getEntry('a')).title, await store.getEntry('gibt-es-nicht')], ['A', null]);
  let message = '';
  try { await store.apply({ put: [entryAt({ id: 'c', title: 'C' }, 1), { ...a, title: '' }], remove: ['b'] }); } catch (error) { message = error.message; }
  assertEqual([message, await titlesOf(store)], ['Titel fehlt.', ['A', 'B']], 'Bei einem Fehler bleibt alles, wie es war');
}

test('LocalStore apply: alles in einem Schritt, die Rückgabe macht es rückgängig', () => checkApply(db.createLocalStore(fakeStorage())));
test('IndexedDB apply: alles in einem Schritt, die Rückgabe macht es rückgängig', async () => {
  const name = 'abi-planer-test-apply';
  await deleteDatabase(name);
  const store = await db.openIdbStore(name);
  try {
    await checkApply(store);
  } finally {
    store.close();
    await deleteDatabase(name);
  }
});
test('IndexedDB verbindet sich neu, wenn iOS die Verbindung im Hintergrund getrennt hat', async () => {
  const name = 'abi-planer-test-reconnect';
  await deleteDatabase(name);
  const store = await db.openIdbStore(name);
  try {
    await store.apply({ put: [entryAt({ id: 'a', title: 'A' }, 1)] });
    store.close(); // wie eine getrennte Verbindung: jede weitere Transaktion schlägt fehl
    assertEqual(await titlesOf(store), ['A']);
    store.close();
    await store.apply({ put: [entryAt({ id: 'b', title: 'B' }, 1)] });
    assertEqual((await titlesOf(store)).sort(), ['A', 'B']);
  } finally {
    store.close();
    await deleteDatabase(name);
  }
});
test('adoptFallback holt Einträge aus dem Ersatzspeicher zurück, der neuere Stand gewinnt', async () => {
  const [main, spare] = [db.createLocalStore(fakeStorage()), db.createLocalStore(fakeStorage())];
  await main.apply({ put: [entryAt({ id: 'a', title: 'A alt' }, 1), entryAt({ id: 'b', title: 'B neu' }, 9)] });
  await spare.apply({ put: [entryAt({ id: 'a', title: 'A neu' }, 5), entryAt({ id: 'b', title: 'B alt' }, 2), entryAt({ id: 'c', title: 'C' }, 3)] });
  await db.adoptFallback(main, spare);
  assertEqual((await titlesOf(main)).sort(), ['A neu', 'B neu', 'C']);
  assertEqual(await titlesOf(spare), [], 'danach ist der Ersatzspeicher leer');
});
test('changedFields liefert nur, was sich geändert hat', () => {
  const entry = entryAt({ title: 'Mathe', time: '16:00', prio: true }, 1);
  assertEqual(db.changedFields(entry, { title: 'Mathe', time: '17:00', prio: true, note: '' }), { time: '17:00' });
  assertEqual(db.changedFields(entry, { title: 'Mathe' }), {});
});
