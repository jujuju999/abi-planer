// Abgleich: Code und Verschlüsselung, Regeln und zwei Geräte mit einer nachgebauten Datenbank.

import { mergeEntries } from '../backup.js';
import { toISODate } from '../dates.js';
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
test('duplicateIds: derselbe Eintrag von zwei Geräten, der neuere bleibt, ein abgehakter immer', () => {
  const gym = (id, fields) => sample({ id, title: 'Gym', time: '13:15', ...fields });
  assertEqual(duplicateIds([gym('hier', { updated: 1 })], [gym('dort', { title: 'gym ', updated: 2 })]), ['hier']);
  assertEqual(duplicateIds([gym('hier', { updated: 1, done: true })], [gym('dort', { updated: 2 })]), ['dort']);
});
test('duplicateIds: zwei gleiche auf einem Gerät und alles, was sich unterscheidet, bleiben', () => {
  const block = (id, fields) => sample({ id, title: 'Mathe', kind: 'lernen', ...fields });
  assertEqual(duplicateIds([block('a'), block('b')], []), []);
  assertEqual(duplicateIds([block('a', { updated: 1 }), block('b', { updated: 1 })], [block('c', { updated: 2 })]), ['a'], 'nur ein Paar');
  assertEqual(duplicateIds([block('a', { note: 'S. 40' }), block('b', { dur: 60 }), block('c', { prio: true })], [block('d'), block('e'), block('f')]), []);
});
test('syncProblem: Hinweis bei einem Fehler oder nach einem Tag ohne Verbindung', () => {
  const day = 24 * 60 * 60 * 1000;
  const text = (state, at) => syncProblem({ state, at, message: 'Grund' }, 10 * day);
  assertEqual([text('ok', 1), text('offline', 9.5 * day), text('offline', 0), text('error', 1)], [null, null, null, 'Grund']);
  assertEqual(text('offline', 8 * day)?.startsWith('Seit über einem Tag'), true);
});

// ---------- Zwei Geräte ----------

const offline = () => Object.assign(new Error('Keine Verbindung.'), { code: 'offline' });
const refused = (code) => Object.assign(new Error('Der Abgleich antwortet gerade nicht (400).'), { code });

/** Nachbau von supabase/schema.sql: Je Eintrag gewinnt der größere Zeitpunkt, Verlierer bekommen den gültigen Stand zurück. */
function fakeServer() {
  const spaces = new Map();
  const noWidget = { space: null, entries: [] };
  const server = { isOnline: true, spaces, widget: noWidget, beforeAnswer: async () => undefined };
  const isAllowed = ({ updated, deleted, payload }) => Number.isInteger(updated) && updated > 0
    && (deleted || (typeof payload === 'string' && payload.length <= 100000));
  function exchange(space, after, incoming) {
    if (incoming.length > 200 || !incoming.every(isAllowed)) throw refused();
    if (incoming.length > 0) space.rev += 1;
    const isLost = ({ id, updated }) => (space.items.get(id)?.updated ?? 0) >= updated;
    const lost = incoming.filter(isLost).map(({ id }) => id);
    incoming.filter((item) => !isLost(item)).forEach((item) => space.items.set(item.id, { payload: null, ...item, rev: space.rev }));
    const isNews = (item) => item.rev > after && (incoming.length === 0 || item.rev < space.rev);
    return { rev: space.rev, items: [...space.items.values()].filter((item) => isNews(item) || lost.includes(item.id)) };
  }
  function create(id) {
    if (spaces.has(id)) return null;
    if (spaces.size >= 3) throw refused('planner_full');
    spaces.set(id, { rev: 0, items: new Map() });
    return null;
  }
  function remove(id) {
    if (server.widget.space === id) server.widget = noWidget;
    spaces.delete(id);
  }
  /** Die Liste für das Widget gehört dem Abgleich, der zuerst da war. */
  function showInWidget(id, entries) {
    if (server.widget.space && server.widget.space !== id) return false;
    server.widget = { space: id, entries };
    return true;
  }
  function answer(name, { p_space: id, p_after: after, p_items: incoming, p_entries: entries }) {
    if (name === 'planner_create') return create(id);
    if (name === 'planner_delete') return void remove(id);
    if (!spaces.has(id)) throw Object.assign(new Error('Zu diesem Code gibt es keinen Abgleich.'), { code: 'planner_unknown_space' });
    return name === 'planner_widget_put' ? showInWidget(id, entries) : exchange(spaces.get(id), after, incoming);
  }
  server.call = async (name, body) => {
    if (!server.isOnline) throw offline();
    const result = answer(name, body);
    await server.beforeAnswer(name, body);
    return result;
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

// ---------- Was schiefgehen kann ----------
const statusOf = (sync) => { let status = null; sync.subscribe((next) => { status = next; })(); return status; };
const spaceIn = (server) => [...server.spaces.values()][0];

test('Abgleich: beim Verbinden bleibt, was es auf einem Gerät zweimal gibt oder was eine andere Notiz hat', () => withDevices(async ({ mac, phone }) => {
  await mac.planner.commit({ put: [entryAt({ id: 'm1', title: 'Block' }, 1), entryAt({ id: 'm2', title: 'Block' }, 2), entryAt({ id: 'm3', title: 'Arzt', note: 'Karte mitnehmen' }, 1)] });
  await phone.planner.commit({ put: [entryAt({ id: 'p1', title: 'Arzt' }, 9)] });
}, async ({ mac, phone }) => {
  assertEqual([await mac.titles(), await phone.titles()], [['Arzt', 'Arzt', 'Block', 'Block'], ['Arzt', 'Arzt', 'Block', 'Block']]);
  assertEqual((await phone.store.getEntry('m3')).note, 'Karte mitnehmen');
}));
test('Abgleich: eine Sicherung holt Gelöschtes zurück, auch wenn die Löschung schon überall angekommen ist', () => withDevices(({ mac }) => mac.add('Gym', { note: 'Beine' }), async ({ mac, phone, both }) => {
  const backup = await mac.store.getEntries(ALL_FROM, ALL_TO);
  await mac.planner.commit({ remove: backup.map(({ id }) => id) });
  await both();
  const { toWrite, added } = mergeEntries([], backup, Date.now());
  await mac.planner.commit({ put: toWrite });
  await both();
  assertEqual([added, await mac.titles(), await phone.titles(), (await phone.find('Gym'))?.note], [1, ['Gym'], ['Gym'], 'Beine']);
}));
test('Abgleich: Rückgängig gewinnt auch, wenn der Eintrag von einem Gerät mit vorgehender Uhr stammt', () => withDevices(async ({ mac }) => {
  await mac.planner.commit({ put: [entryAt({ id: 'z', title: 'Zukunft' }, Date.now() + 60 * 60 * 1000)] });
}, async ({ mac, phone, both }) => {
  await mac.planner.commit({ remove: ['z'] });
  await both();
  assertEqual(await phone.titles(), []);
  await mac.planner.undo();
  await both();
  assertEqual([await mac.titles(), await phone.titles()], [['Zukunft'], ['Zukunft']]);
}));
test('Abgleich: ein Eintrag ohne brauchbaren Zeitstempel (von Hand gebaute Datei) hält nichts auf', () => withDevices(async ({ mac }) => {
  await mac.planner.commit({ put: [entryAt({ id: 'null', title: 'Ohne Zeit' }, 0), entryAt({ id: 'komma', title: 'Krumme Zeit' }, 1700000000000.25)] });
  await mac.add('Gym');
}, async ({ mac, phone }) => {
  assertEqual([await phone.titles(), await mac.store.getPending()], [['Gym', 'Krumme Zeit', 'Ohne Zeit'], []]);
}));
test('Abgleich: eine riesige Notiz bleibt auf dem Gerät, alles andere gleicht sich ab, und der Hinweis nennt den Eintrag', () => withDevices(async ({ mac, phone }) => {
  await mac.add('Gym', { time: '10:00' });
  await phone.add('Gym', { time: '10:00' });
  await phone.add('Riesig', { note: 'ü'.repeat(40000) });
  await phone.planner.commit({ put: Array.from({ length: 250 }, (_, i) => entryAt({ id: `n${i}`, title: `Nr. ${i}` }, i + 1)) });
}, async ({ mac, phone, both }) => {
  assertEqual([(await mac.titles()).length, await mac.find('Riesig')], [251, undefined], 'Gym nur einmal, dazu 250 andere');
  assertEqual(statusOf(phone.sync).message, '„Riesig“ ist zu lang für den Abgleich. Kürze die Notiz.');
  await phone.planner.update(await phone.find('Riesig'), { note: 'kurz' });
  await both();
  assertEqual([(await mac.find('Riesig')).note, statusOf(phone.sync).state], ['kurz', 'ok']);
}));
test('Abgleich: was ganz am Ende eines Durchgangs dazukommt, folgt gleich danach', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone }) => {
  const { getSync } = mac.store;
  let later = null;
  mac.store.getSync = async (name) => {
    if (name === 'twins' && !later) {
      await mac.add('Kino');
      later = mac.sync.now();
    }
    return getSync(name);
  };
  await mac.sync.now();
  await later;
  await phone.sync.now();
  assertEqual([await mac.store.getPending(), await phone.titles()], [[], ['Gym', 'Kino']]);
}));
test('Abgleich: ein Eintrag, der zu lang war und gelöscht wird, hinterlässt keinen Hinweis', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac }) => {
  await mac.add('Riesig', { note: 'x'.repeat(80000) });
  await mac.sync.now();
  await mac.planner.commit({ remove: [(await mac.find('Riesig')).id] });
  await mac.sync.now();
  assertEqual([statusOf(mac.sync).state, await mac.store.getPending()], ['ok', []]);
}));
test('Abgleich: mehr als 200 Einträge kommen alle an', () => withDevices(async ({ mac }) => {
  await mac.planner.commit({ put: Array.from({ length: 450 }, (_, i) => entryAt({ id: `n${i}`, title: `Nr. ${i}` }, i + 1)) });
}, async ({ phone }) => {
  assertEqual((await phone.titles()).length, 450);
}));
test('Abgleich: Löschen kann nur ein Gerät mit dem Code, nicht die Datenbank', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone, server, both }) => {
  const space = spaceIn(server);
  const { id } = await mac.find('Gym');
  space.rev += 1;
  space.items.set(id, { id, updated: Date.now() + 1e9, deleted: true, payload: null, rev: space.rev });
  await both();
  assertEqual([await mac.titles(), await phone.titles()], [['Gym'], ['Gym']]);
}));
test('Abgleich: gelöscht wird verschlüsselt, die Datenbank bekommt nur Kennung, Zeitpunkt und Text', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, server, both }) => {
  const { id } = await mac.find('Gym');
  await mac.planner.commit({ remove: [id] });
  await both();
  const { deleted, payload } = spaceIn(server).items.get(id);
  assertEqual([deleted, typeof payload], [false, 'string']);
}));

/** Ein Gerät mit eigenem Speicher; räumt danach auf. */
async function withDevice(server, work) {
  const device = await openDevice('abi-planer-test-single', server);
  try { await work(device); } finally { await device.close(); }
}
const failOnce = (server, wanted) => {
  let isFirst = true;
  server.beforeAnswer = async (name, body) => {
    if (!isFirst || !wanted(name, body)) return;
    isFirst = false;
    throw offline();
  };
};

test('Abgleich starten: kommt nur die Antwort nicht an, belegt ein neuer Versuch keinen zweiten Platz', () => {
  const server = fakeServer();
  return withDevice(server, async ({ sync }) => {
    failOnce(server, (name) => name === 'planner_create');
    assertEqual(await messageOf(() => sync.createSpace()), 'Keine Verbindung.');
    assertEqual(await sync.getCode(), undefined);
    await sync.createSpace();
    assertEqual([server.spaces.size, (await sync.getCode()).length], [1, 26]);
  });
});
test('Abgleich starten: klappt der erste Durchgang nicht, läuft er trotzdem und holt alles nach', () => {
  const server = fakeServer();
  return withDevice(server, async ({ sync, add }) => {
    await add('Gym');
    failOnce(server, (name) => name === 'planner_sync');
    await sync.createSpace();
    assertEqual([(await sync.getCode()).length, statusOf(sync).state], [26, 'offline']);
    await sync.now();
    assertEqual([statusOf(sync).state, server.spaces.size, spaceIn(server).items.size], ['ok', 1, 2], 'der Eintrag und die Einstellungen');
  });
});
test('Abgleich verbinden: klappt der erste Durchgang nicht, kommt alles später und Gleiches wird noch zusammengelegt', () => {
  const server = fakeServer();
  return withDevice(server, async (mac) => {
    await mac.add('Doppelt', { time: '10:00' });
    await mac.sync.createSpace();
    const phone = await openDevice('abi-planer-test-phone', server);
    try {
      await phone.add('Doppelt', { time: '10:00' });
      await phone.add('Nur Handy');
      failOnce(server, (name, body) => name === 'planner_sync' && body.p_items.length > 0);
      assertEqual(await phone.sync.join(await mac.sync.getCode()), false, 'verbunden, aber noch nicht fertig');
      await phone.sync.now();
      await mac.sync.now();
      assertEqual([await phone.titles(), await mac.titles()], [['Doppelt', 'Nur Handy'], ['Doppelt', 'Nur Handy']]);
    } finally { await phone.close(); }
  });
});
test('Abgleich: wird er beendet, während eine Anfrage läuft, bleibt kein alter Stand zurück', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, server }) => {
  server.beforeAnswer = async (name) => { if (name === 'planner_sync') await mac.sync.leave({ isEverywhere: false }); };
  await mac.sync.now();
  assertEqual([await mac.sync.getCode(), await mac.store.getSync('rev'), await mac.titles()], [undefined, undefined, ['Gym']]);
}));
test('Abgleich: beenden und anders verbinden, während eine Anfrage läuft, schickt nichts mehr an den alten', () => withDevices(({ mac }) => mac.add('Doppelt', { time: '10:00' }), async ({ mac, server }) => {
  const old = spaceIn(server);
  await withDevice(server, async (ipad) => {
    await ipad.add('Doppelt', { time: '10:00' });
    await ipad.add('Kino');
    await ipad.sync.createSpace();
    const code = await ipad.sync.getCode();
    let joined = null;
    server.beforeAnswer = async () => {
      if (joined) return;
      joined = mac.sync.leave({ isEverywhere: false }).then(() => mac.sync.join(code));
      while ((await mac.sync.getCode()) !== code) await new Promise((resolve) => { setTimeout(resolve, 1); });
    };
    const before = old.rev;
    await mac.sync.now();
    assertEqual([await joined, await mac.titles(), old.rev], [true, ['Doppelt', 'Kino'], before]);
  });
}));
test('Abgleich: bricht eine Anfrage ab, während die App zurückkommt, folgt gleich noch ein Versuch', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, phone, server }) => {
  await phone.add('Kino');
  await phone.sync.now();
  let count = 0;
  server.beforeAnswer = async (name) => {
    if (name !== 'planner_sync') return;
    count += 1;
    if (count > 1) return;
    mac.sync.now(); // iOS hat die App angehalten, die alte Anfrage ist verloren
    throw offline();
  };
  await mac.sync.now();
  assertEqual([await mac.titles(), statusOf(mac.sync).state, count], [['Gym', 'Kino'], 'ok', 2]);
}));
test('Abgleich: eine Fehlermeldung vom Browser wird nicht gezeigt, sondern ein verständlicher Satz', () => withDevices(({ mac }) => mac.add('Gym'), async ({ mac, server }) => {
  server.beforeAnswer = async () => { throw new TypeError('Load failed'); };
  await messageOf(() => mac.sync.now());
  assertEqual(statusOf(mac.sync), { ...statusOf(mac.sync), state: 'error', message: 'Der Abgleich klappt gerade nicht. Deine Änderungen sind hier gespeichert.' });
}));

// ---------- Widget auf dem iPhone ----------
const today = toISODate(new Date());
/** Ein Eintrag von früher: Das Widget zeigt ihn nie, egal wann die Tests laufen. */
const addOld = ({ mac }) => mac.add('Gym', { date: '2020-01-01' });
const widgetTitles = (server) => server.widget.entries.map(({ title }) => title);
/** Lässt nur Anfragen für das Widget scheitern. */
const failWidget = (server, error) => { server.beforeAnswer = async (name) => { if (name === 'planner_widget_put') throw error; }; };

test('Widget: bekommt offene Einträge von allen Geräten, nur Titel und Zeiten, und Abgehaktes fällt weg', () => withDevices(({ mac }) => mac.add('Reading', { date: today, time: '09:00', dur: 60, note: 'S. 12' }), async ({ phone, server, both }) => {
  await phone.add('Listening', { date: today, time: '08:00', dur: 45 });
  await both();
  assertEqual(server.widget.entries, [{ date: today, time: '08:00', dur: 45, title: 'Listening' }, { date: today, time: '09:00', dur: 60, title: 'Reading' }]);
  await phone.planner.update(await phone.find('Listening'), { done: true });
  await phone.sync.now();
  assertEqual(widgetTitles(server), ['Reading']);
}));
test('Widget: geschickt wird nur, wenn sich dort etwas ändert', () => withDevices(addOld, async ({ mac, server }) => {
  let count = 0;
  server.beforeAnswer = async (name) => { if (name === 'planner_widget_put') count += 1; };
  await mac.sync.now();
  await mac.planner.update(await mac.find('Gym'), { note: 'Beine' });
  await mac.sync.now();
  assertEqual(count, 0, 'eine Notiz sieht das Widget nicht');
  await mac.add('Kino', { date: today });
  await mac.sync.now();
  await mac.sync.now();
  assertEqual([count, widgetTitles(server)], [1, ['Kino']]);
}));
test('Widget: nimmt die Datenbank die Liste nicht an, läuft der Abgleich weiter, und der Hinweis sagt es', () => withDevices(addOld, async ({ mac, phone, server }) => {
  failWidget(server, refused());
  await mac.add('Kino', { date: today });
  await mac.sync.now();
  await phone.sync.now();
  const { state, message } = statusOf(mac.sync);
  assertEqual([state, message.startsWith('Das Widget bekommt gerade keine neuen Aufgaben'), await phone.titles()], ['error', true, ['Gym', 'Kino']]);
  server.beforeAnswer = async () => undefined;
  await mac.sync.now();
  assertEqual([statusOf(mac.sync).state, widgetTitles(server)], ['ok', ['Kino']]);
}));
test('Widget: ohne Verbindung wird die Liste nachgeholt', () => withDevices(addOld, async ({ mac, server }) => {
  failWidget(server, offline());
  await mac.add('Kino', { date: today });
  assertEqual([await messageOf(() => mac.sync.now()), statusOf(mac.sync).state], ['Keine Verbindung.', 'offline']);
  server.beforeAnswer = async () => undefined;
  await mac.sync.now();
  assertEqual([statusOf(mac.sync).state, widgetTitles(server)], ['ok', ['Kino']]);
}));
test('Widget: wird der Abgleich beendet, während die Liste hochgeht, ist er danach aus', () => withDevices(addOld, async ({ mac, server }) => {
  server.beforeAnswer = async (name) => { if (name === 'planner_widget_put') await mac.sync.leave({ isEverywhere: true }); };
  await mac.add('Kino', { date: today });
  await mac.sync.now();
  assertEqual([statusOf(mac.sync).state, server.widget.entries, await mac.titles()], ['off', [], ['Gym', 'Kino']]);
}));
