// planner.js: Einträge ändern, zurücknehmen, mit anderen Fenstern abgleichen.

import { createLocalStore } from '../db.js';
import { createPlanner } from '../planner.js';
import { assertEqual, entryAt, fakeStorage, test } from './harness.js';

/** Zwei Fenster auf demselben Speicher, verbunden wie über einen BroadcastChannel. */
async function openWindows(count = 1) {
  const store = createLocalStore(fakeStorage());
  const listeners = [];
  const windows = [];
  for (let i = 0; i < count; i += 1) {
    const seen = [];
    const channel = {
      postMessage: () => Promise.all(listeners.filter((_, other) => other !== i).map((listener) => listener())),
      addEventListener: (_, listener) => listeners.push(listener),
    };
    const onError = (error) => { throw error; };
    windows.push({ seen, planner: await createPlanner({ store, channel, onError, onChange: (data) => seen.push(data) }) });
  }
  return { store, windows };
}
const titles = (data) => data.entries.map((e) => e.title);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('planner: commit speichert alles auf einmal, undo nimmt es zurück', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  assertEqual(titles(seen.at(-1)), [], 'meldet den ersten Stand sofort');
  await planner.commit({ put: [entryAt({ id: 'a', title: 'A' }, 1), entryAt({ id: 'b', title: 'B' }, 1)] });
  assertEqual(titles(seen.at(-1)), ['A', 'B']);
  assertEqual(await planner.undo(), true);
  assertEqual(titles(seen.at(-1)), []);
  assertEqual(await planner.undo(), false, 'nur ein Schritt');
});
test('planner: ein gelöschter Eintrag kommt mit neuem Änderungszeitpunkt zurück', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  await planner.commit({ put: [entryAt({ id: 'a', title: 'A' }, 5)] });
  await planner.commit({ remove: ['a'] });
  assertEqual(titles(seen.at(-1)), []);
  await planner.undo();
  const [entry] = seen.at(-1).entries;
  assertEqual([entry.title, entry.created, entry.updated > 5], ['A', 5, true]);
});
test('planner: update ändert den gespeicherten Stand, nicht die alte Kopie im Fenster', async () => {
  const { windows: [first, second] } = await openWindows(2);
  const old = entryAt({ id: 'a', title: 'Alt' }, 1);
  await first.planner.commit({ put: [old] });
  await first.planner.update(old, { title: 'Neu benannt' });
  await second.planner.update(old, { done: true });
  await settle();
  const [entry] = first.seen.at(-1).entries;
  assertEqual([entry.title, entry.done], ['Neu benannt', true]);
});
test('planner: Änderungen und Einstellungen erscheinen im anderen Fenster', async () => {
  const { windows: [first, second] } = await openWindows(2);
  await first.planner.commit({ put: [entryAt({ id: 'a', title: 'A' }, 1)] });
  await settle();
  assertEqual(titles(second.seen.at(-1)), ['A']);
  await first.planner.saveSettings({ ...first.seen.at(-1).settings, dayStart: 6 });
  await settle();
  assertEqual(second.seen.at(-1).settings.dayStart, 6);
});
test('planner: ein inzwischen gelöschter Eintrag wird beim Speichern neu angelegt statt verloren', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  const entry = entryAt({ id: 'a', title: 'A' }, 1);
  await planner.commit({ put: [entry] });
  await planner.commit({ remove: ['a'] });
  await planner.update(entry, { title: 'Doch noch' });
  assertEqual(titles(seen.at(-1)), ['Doch noch']);
});
test('planner: zwei Änderungen kurz hintereinander überholen sich nicht', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  const entry = entryAt({ id: 'a', title: 'Alt' }, 1);
  await planner.commit({ put: [entry] });
  await Promise.all([planner.update(entry, { title: 'Neu' }), planner.update(entry, { done: true })]);
  const [stored] = seen.at(-1).entries;
  assertEqual([stored.title, stored.done], ['Neu', true]);
});
test('planner: updateAll ändert mehrere Einträge in einem Schritt, den undo wieder zurücknimmt', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  const [a, b] = [entryAt({ id: 'a', title: 'A' }, 1), entryAt({ id: 'b', title: 'B' }, 1)];
  await planner.commit({ put: [a, b] });
  const before = seen.length;
  await planner.updateAll([{ entry: a, changes: { date: '2027-02-01' } }, { entry: b, changes: { date: '2027-02-02' } }]);
  assertEqual([seen.at(-1).entries.map((e) => e.date), seen.length - before], [['2027-02-01', '2027-02-02'], 1]);
  await planner.undo();
  assertEqual(seen.at(-1).entries.map((e) => e.date), ['2027-01-11', '2027-01-11']);
});
test('planner: ein Fehler blockiert die nächste Änderung nicht', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  let message = '';
  try { await planner.commit({ put: [{ ...entryAt({ id: 'a' }, 1), title: '' }] }); } catch (error) { message = error.message; }
  await planner.commit({ put: [entryAt({ id: 'b', title: 'B' }, 1)] });
  assertEqual([message, titles(seen.at(-1))], ['Titel fehlt.', ['B']]);
});
test('planner: ohne Neuigkeiten wird nichts gemeldet', async () => {
  const { windows: [{ planner, seen }] } = await openWindows();
  const before = seen.length;
  await planner.reload();
  assertEqual(seen.length, before);
});
