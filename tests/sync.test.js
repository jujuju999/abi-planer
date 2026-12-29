// Abgleich: Code und Verschlüsselung, Regeln und zwei Geräte mit einer nachgebauten Datenbank.

import { ALL_FROM, ALL_TO, openIdbStore, updateEntry } from '../db.js';
import { createPlanner } from '../planner.js';
import { createSync } from '../sync.js';
import { createCode, decryptItem, deriveKeys, encryptItem, formatCode, parseCode } from '../sync-crypto.js';
import { SETTINGS_ID, duplicateIds, nextUpdated, pickRemote, syncProblem } from '../sync-rules.js';
import { assertEqual, entryAt, sample, test } from './harness.js';

async function messageOf(work) {
  try { await work(); } catch (error) { return error.message; }
  return '';
}

// ---------- Code und Verschlüsselung ----------
test('Code: 26 Zeichen, Schreibweise egal, Verwechslungen werden verstanden', () => {
  const code = createCode();
  assertEqual([code.length, parseCode(code), parseCode(` ${formatCode(code).toLowerCase()} `)], [26, code, code]);
  assertEqual(parseCode('oOiIlL'.padEnd(26, '7')), '001111'.padEnd(26, '7'));
  assertEqual([parseCode('7KQ2'), parseCode('U'.repeat(26))], [null, null]);
});
test('Verschlüsselung: nur mit dem Code und nur für diesen Eintrag und Stand lesbar', async () => {
  const [mine, other] = [await deriveKeys('A'.repeat(26)), await deriveKeys('B'.repeat(26))];
  assertEqual([mine.space.length, mine.space === other.space], [43, false]);
  const item = { id: 'a', updated: 5, payload: await encryptItem(mine.key, { id: 'a', updated: 5, data: { title: 'Übung' } }) };
  assertEqual([await decryptItem(mine.key, item), item.payload.includes('bung')], [{ title: 'Übung' }, false]);
  const isRefused = async (key, changed) => { try { await decryptItem(key, changed); return false; } catch { return true; } };
  assertEqual([await isRefused(other.key, item), await isRefused(mine.key, { ...item, updated: 6 }), await isRefused(mine.key, { ...item, id: 'b' })], [true, true, true]);
});

// ---------- Regeln ----------
test('nextUpdated: immer größer als der alte Stand, auch wenn die Uhr nachgeht', () => {
  assertEqual([nextUpdated(undefined, 100), nextUpdated(50, 100), nextUpdated(200, 100)], [100, 100, 201]);
  assertEqual(updateEntry(entryAt({ id: 'a' }, 200), { done: true }, 100).updated, 201);
});
test('pickRemote: übernimmt nur Neueres, Löschungen nur für Vorhandenes', () => {
  const remote = [
    { id: 'neu', updated: 5, deleted: false, data: { id: 'neu' } }, { id: 'alt', updated: 5, deleted: false, data: { id: 'alt' } },
    { id: 'weg', updated: 9, deleted: true, data: null }, { id: 'fremd', updated: 9, deleted: true, data: null },
    { id: 'hier gelöscht', updated: 5, deleted: false, data: {} }, { id: SETTINGS_ID, updated: 3, deleted: false, data: { dayStart: 6 } },
  ];
  const { put, remove, settings, newer } = pickRemote(remote, new Map([['alt', 5], ['weg', 5]]), new Map([['hier gelöscht', 7]]));
  assertEqual([put.map((e) => e.id), remove, settings.data.dayStart, newer.length], [['neu'], ['weg'], 6, 4]);
});
test('duplicateIds: gleicher Eintrag von zwei Geräten, der neuere bleibt', () => {
  const list = [sample({ id: 'a', title: 'Gym', time: '13:15', updated: 1 }), sample({ id: 'b', title: 'gym ', time: '13:15', updated: 2 }), sample({ id: 'c', title: 'Gym', time: '18:00', updated: 1 })];
  assertEqual(duplicateIds(list), ['a']);
});
test('syncProblem: Hinweis bei einem Fehler oder nach einem Tag ohne Verbindung', () => {
  const day = 24 * 60 * 60 * 1000;
  const text = (state, at) => syncProblem({ state, at, message: 'Grund' }, 10 * day);
  assertEqual([text('ok', 1), text('offline', 9.5 * day), text('offline', 0), text('error', 1)], [null, null, null, 'Grund']);
  assertEqual(text('offline', 8 * day)?.startsWith('Seit über einem Tag'), true);
});

// ---------- Zwei Geräte ----------

/** Nachbau von supabase/schema.sql: Je Eintrag gewinnt der größere Zeitpunkt, Verlierer bekommen den gültigen Stand zurück. */
function fakeServer() {
  const spaces = new Map();
  const server = { isOnline: true, spaces, beforeAnswer: async () => undefined };
  function exchange(space, after, incoming) {
    if (incoming.length > 0) space.rev += 1;
    const isLost = ({ id, updated }) => (space.items.get(id)?.updated ?? 0) >= updated;
    const lost = incoming.filter(isLost).map(({ id }) => id);
    incoming.filter((item) => !isLost(item)).forEach((item) => space.items.set(item.id, { payload: null, ...item, rev: space.rev }));
    const isNews = (item) => item.rev > after && (incoming.length === 0 || item.rev < space.rev);
    return { rev: space.rev, items: [...space.items.values()].filter((item) => isNews(item) || lost.includes(item.id)) };
  }
  server.call = async (name, { p_space: id, p_after: after, p_items: incoming }) => {
    if (!server.isOnline) throw Object.assign(new Error('Keine Verbindung.'), { code: 'offline' });
    if (name === 'planner_create') return void spaces.set(id, { rev: 0, items: new Map() });
    if (name === 'planner_delete') return void spaces.delete(id);
    if (!spaces.has(id)) throw Object.assign(new Error('Zu diesem Code gibt es keinen Abgleich.'), { code: 'planner_unknown_space' });
    const answer = exchange(spaces.get(id), after, incoming);
    await server.beforeAnswer();
    return answer;
  };
  return server;
}

const deleteDatabase = (name) => new Promise((resolve) => {
  const request = indexedDB.deleteDatabase(name);
  ['onsuccess', 'onerror', 'onblocked'].forEach((event) => { request[event] = () => resolve(); });
});

async function openDevice(name, server) {
  await deleteDatabase(name);
  const store = await openIdbStore(name);
  const planner = await createPlanner({ store, onChange: () => undefined, onError: (error) => { throw error; } });
  const sync = createSync({ store, planner, call: server.call });
  const entries = () => store.getEntries(ALL_FROM, ALL_TO);
  const find = async (title) => (await entries()).find((entry) => entry.title === title);
  const titles = async () => (await entries()).map((entry) => entry.title).sort();
  const add = (title, fields = {}) => planner.commit({ put: [entryAt({ id: `${name}-${title}`, title, ...fields }, Date.now())] });
  return { store, planner, sync, find, titles, add, close: () => { store.close(); return deleteDatabase(name); } };
}

/** Mac und Handy; Mac startet den Abgleich, das Handy kommt mit dem Code dazu. */
async function withDevices(prepare, check) {
  const server = fakeServer();
  const [mac, phone] = [await openDevice('abi-planer-test-mac', server), await openDevice('abi-planer-test-phone', server)];
  try {
    await prepare({ mac, phone });
    await mac.sync.createSpace();
    await phone.sync.join(formatCode(await mac.sync.getCode()));
    await mac.sync.now();
    await check({ mac, phone, server, both: async () => { await mac.sync.now(); await phone.sync.now(); await mac.sync.now(); } });
  } finally {
    await mac.close();
    await phone.close();
  }
}

test('Abgleich: beim Verbinden kommt alles zusammen, auch früher Gelöschtes geht nicht verloren', () => withDevices(async ({ mac, phone }) => {
  const shared = entryAt({ id: 'plan-1', title: 'Aus derselben Datei' }, 5);
  await mac.planner.commit({ put: [shared] });
  await phone.planner.commit({ put: [shared] });
  await phone.planner.commit({ remove: ['plan-1'] });
  await mac.add('Nur Mac');
  await phone.add('Nur Handy');
  await mac.add('Doppelt', { time: '10:00' });
  await phone.add('Doppelt', { time: '10:00' });
  await mac.planner.saveSettings({ ...(await mac.store.getSettings()), dayStart: 6 });
}, async ({ mac, phone }) => {
  assertEqual(await phone.titles(), ['Aus derselben Datei', 'Doppelt', 'Nur Handy', 'Nur Mac']);
  assertEqual(await mac.titles(), await phone.titles());
  assertEqual((await phone.store.getSettings()).dayStart, 6, 'die Einstellungen kommen vom ersten Gerät');
  assertEqual([await mac.store.getPending(), await phone.store.getPending()], [[], []]);
}));
test('Abgleich: ändern, löschen und zurücknehmen kommen auf dem anderen Gerät an', () => withDevices(({ mac }) => mac.add('Lernen'), async ({ mac, phone, both }) => {
  await phone.planner.update(await phone.find('Lernen'), { done: true });
  await both();
  assertEqual((await mac.find('Lernen')).done, true);
  await mac.planner.commit({ remove: [(await mac.find('Lernen')).id] });
  await both();
  assertEqual(await phone.titles(), []);
  await mac.planner.undo();
  await both();
  assertEqual((await phone.find('Lernen')).done, true);
}));
test('Abgleich: ohne Verbindung geht nichts verloren, danach gewinnt die spätere Änderung', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone, server, both }) => {
  server.isOnline = false;
  await mac.planner.update(await mac.find('Gym'), { note: 'Mac' });
  await mac.add('Offline Mac');
  await new Promise((resolve) => setTimeout(resolve, 5));
  await phone.planner.update(await phone.find('Gym'), { note: 'Handy' });
  await phone.add('Offline Handy');
  assertEqual(await messageOf(() => phone.sync.now()), 'Keine Verbindung.');
  server.isOnline = true;
  await both();
  assertEqual([(await mac.find('Gym')).note, (await phone.find('Gym')).note], ['Handy', 'Handy']);
  assertEqual([await mac.titles(), await phone.titles()], [['Gym', 'Offline Handy', 'Offline Mac'], ['Gym', 'Offline Handy', 'Offline Mac']]);
}));
test('Abgleich: eine Änderung während des Hochladens bleibt vorgemerkt und geht gleich danach raus', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone, server }) => {
  await mac.planner.update(await mac.find('Gym'), { note: 'eins' });
  let isFirst = true;
  server.beforeAnswer = async () => {
    if (!isFirst) return;
    isFirst = false;
    await mac.planner.update(await mac.find('Gym'), { note: 'zwei' });
    mac.sync.now();
  };
  await mac.sync.now();
  await phone.sync.now();
  assertEqual([(await phone.find('Gym')).note, await mac.store.getPending()], ['zwei', []]);
}));
test('Abgleich: falscher Code verändert nichts, überall beenden löscht die Datenbank und lässt die Einträge stehen', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone, server }) => {
  const other = await openDevice('abi-planer-test-other', server);
  assertEqual([await messageOf(() => other.sync.join('7KQ2')), await messageOf(() => other.sync.join('7'.repeat(26)))],
    ['Der Code hat 26 Zeichen. Prüf ihn noch einmal.', 'Zu diesem Code gibt es keinen Abgleich.']);
  assertEqual(await other.sync.getCode(), undefined);
  await other.close();
  await phone.sync.leave({ isEverywhere: true });
  assertEqual([server.spaces.size, await phone.titles(), await phone.sync.getCode()], [0, ['Gym'], undefined]);
  let status = null;
  mac.sync.subscribe((next) => { status = next; });
  await messageOf(() => mac.sync.now());
  assertEqual([status.state, status.message.startsWith('Der Abgleich wurde auf einem anderen Gerät beendet'), await mac.titles()], ['error', true, ['Gym']]);
}));
