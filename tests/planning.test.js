// planning.js: Wiederholungen, Offengebliebenes, Lernplan bis zur Prüfung, Suche.

import * as planning from '../planning.js';
import { DEFAULT_SUBJECTS } from '../db.js';
import { assertEqual, assertThrows, sample, test } from './harness.js';

const TODAY = '2026-12-14'; // Montag
const ABI = '2027-03-01';

// ---------- Wiederholungen ----------

test('repeatDates: einmalig, täglich, werktags, alle 2 Tage, wöchentlich, alle 2 Wochen', () => {
  const dates = (repeat, until) => planning.repeatDates({ date: '2026-12-17', repeat, until }).map((iso) => iso.slice(5));
  assertEqual(dates('', '2026-12-31'), ['12-17']);
  assertEqual(dates('day', '2026-12-20'), ['12-17', '12-18', '12-19', '12-20']);
  assertEqual(dates('workday', '2026-12-22'), ['12-17', '12-18', '12-21', '12-22']);
  assertEqual(dates('day2', '2026-12-22'), ['12-17', '12-19', '12-21']);
  assertEqual(dates('week', '2027-01-07'), ['12-17', '12-24', '12-31', '01-07']);
  assertEqual(dates('week2', '2027-01-07'), ['12-17', '12-31']);
});
test('repeatDates: höchstens MAX_REPEATS Tage', () => {
  assertEqual(planning.repeatDates({ date: '2026-12-17', repeat: 'day', until: '2029-01-01' }).length, planning.MAX_REPEATS);
});
test('defaultUntil: bis zum Tag vor dem Abi, sonst zwölf Wochen', () => {
  assertEqual(planning.defaultUntil('2026-12-21', ABI), '2027-02-28');
  assertEqual(planning.defaultUntil('2027-03-01', ABI), '2027-05-24');
  assertEqual(planning.defaultUntil('2026-12-21', ''), '2027-03-15');
});
test('expandRepeat: je Tag ein Satz Felder, sonst unverändert', () => {
  const fields = { title: 'Gym', date: '2026-12-21', repeat: 'week', until: '2027-01-04' };
  assertEqual(planning.expandRepeat(fields, ABI).map((f) => [f.title, f.date]), [['Gym', '2026-12-21'], ['Gym', '2026-12-28'], ['Gym', '2027-01-04']]);
  assertEqual(planning.expandRepeat({ ...fields, until: '' }, '2027-01-05').length, 3, 'ohne Ende bis zum Abi');
  assertEqual(planning.expandRepeat({ title: 'Kino', date: '2026-12-21' }, ABI), [{ title: 'Kino', date: '2026-12-21' }]);
  assertEqual(planning.expandRepeat({ ...fields, date: '' }, ABI).length, 1, 'ein fehlendes Datum meldet erst createEntry');
  assertThrows(() => planning.expandRepeat({ ...fields, until: '2026-12-01' }, ABI));
});
test('createEntries: eine Wiederholung wird zu einzelnen Einträgen mit gemeinsamem Zeitpunkt', () => {
  const entries = planning.createEntries({ title: 'Gym', date: '2026-12-21', kind: 'termin', repeat: 'week', until: '2027-01-04' }, { abiDate: ABI, now: 77 });
  assertEqual(entries.map((e) => [e.date, e.created, 'repeat' in e]), [['2026-12-21', 77, false], ['2026-12-28', 77, false], ['2027-01-04', 77, false]]);
  assertEqual(new Set(entries.map((e) => e.id)).size, 3);
  assertEqual(planning.followingInSeries(entries, entries[0]).length, 2);
});
test('seriesEdits: Änderungen gelten auch für die folgenden, das Datum wandert um gleich viele Tage mit', () => {
  const entry = sample({ id: 'a', date: '2026-12-21', time: '18:00' });
  const later = [sample({ id: 'b', date: '2026-12-28' }), sample({ id: 'c', date: '2027-01-04' })];
  const edits = (changes) => planning.seriesEdits(entry, changes, later).map(({ entry: { id }, changes: next }) => [id, next]);
  assertEqual(edits({ time: '19:00', done: true }), [['a', { time: '19:00', done: true }], ['b', { time: '19:00' }], ['c', { time: '19:00' }]]);
  assertEqual(edits({ date: '2026-12-22' }), [['a', { date: '2026-12-22' }], ['b', { date: '2026-12-29' }], ['c', { date: '2027-01-05' }]]);
  assertEqual(edits({ done: true }), [['a', { done: true }]], 'erledigt ist nur der eine');
});
test('followingInSeries: spätere Einträge aus demselben Schritt mit demselben Titel', () => {
  const gym = (date, fields) => sample({ title: 'Gym', date, created: 5, ...fields });
  const first = gym('2026-12-21');
  const later = gym('2026-12-28');
  const others = [gym('2026-12-14'), gym('2027-01-04', { created: 6 }), gym('2027-01-04', { title: 'Kino' })];
  assertEqual(planning.followingInSeries([first, later, ...others], first), [later]);
});

// ---------- Offen geblieben ----------

test('openTasks: offene Aufgaben und Lernblöcke der letzten zwei Wochen, neueste zuerst', () => {
  const entries = [
    sample({ id: 'alt', date: '2026-11-29' }), sample({ id: 'grenze', date: '2026-11-30' }),
    sample({ id: 'fertig', date: '2026-12-10', done: true }), sample({ id: 'termin', date: '2026-12-10', kind: 'termin' }),
    sample({ id: 'lernen', date: '2026-12-13', kind: 'lernen' }), sample({ id: 'heute', date: TODAY }),
  ];
  assertEqual(planning.openTasks(entries, TODAY).map((e) => e.id), ['lernen', 'grenze']);
});
test('moveToToday: Einträge mit Uhrzeit bekommen nacheinander freie Zeiten, die übrigen keine', () => {
  const day = [sample({ date: TODAY, time: '18:00', dur: 60 })];
  const tasks = [sample({ id: 'a', date: '2026-12-10', time: '15:00', dur: 60 }), sample({ id: 'b', date: '2026-12-11', time: '15:00', dur: 45 }), sample({ id: 'c', date: '2026-12-12' })];
  const move = (dayEnd) => planning.moveToToday(tasks, day, { today: TODAY, nowMinutes: 16 * 60 + 5, dayStart: 7, dayEnd })
    .map(({ entry, changes }) => [entry.id, changes.date, changes.time]);
  assertEqual(move(22), [['a', TODAY, '19:00'], ['b', TODAY, '20:00'], ['c', TODAY, '']]);
  assertEqual(move(19), [['a', TODAY, '16:15'], ['b', TODAY, '17:15'], ['c', TODAY, '']]);
  assertEqual(move(17), [['a', TODAY, ''], ['b', TODAY, '16:15'], ['c', TODAY, '']], 'passt nichts mehr, ohne Uhrzeit');
});

// ---------- Lernplan ----------

const exam = sample({ id: 'exam', date: '2026-12-21', kind: 'klausur', subject: 'chemie', title: 'Chemie Kursarbeit' });
const options = { exam, entries: [], today: TODAY, nowMinutes: 17 * 60 + 25, blocks: 3, minutes: 60, weekdays: [0, 1, 2, 3, 4, 5, 6], from: '15:00', dayEnd: 22 };
const slots = (changes) => planning.studyPlan({ ...options, ...changes }).map(({ date, time }) => `${date.slice(8)} ${time}`);

test('studyPlan: gleichmäßig verteilt von heute bis zum Tag vor der Prüfung', () => {
  assertEqual(slots(), ['14 17:30', '17 15:00', '20 15:00']);
  assertEqual(slots({ blocks: 1 }), ['20 15:00'], 'ein einzelner Block liegt am Vortag');
});
test('studyPlan: nur an den gewählten Wochentagen und nur in freien Zeiten', () => {
  const busy = [sample({ date: '2026-12-19', time: '14:00', dur: 150 }), sample({ date: '2026-12-20', time: '15:00', dur: 420 })];
  assertEqual(slots({ weekdays: [5, 6], entries: busy }), ['19 16:30', '19 17:30', '19 18:30'], 'Sonntag ist voll');
  assertEqual(slots({ weekdays: [5], blocks: 9, entries: busy }).length, 5, 'mehr passt nicht hinein');
  assertEqual(slots({ weekdays: [] }), []);
});
test('studyPlan: mehr Blöcke als Tage kommen in mehreren Runden dazu', () => {
  assertEqual(slots({ blocks: 4, weekdays: [3, 4] }), ['17 15:00', '17 16:00', '18 15:00', '18 16:00']);
});
test('studyPlan: heute nur, wenn noch Zeit ist; vergangene Prüfungen ergeben nichts', () => {
  assertEqual(slots({ blocks: 2, nowMinutes: 21 * 60 + 30 }), ['15 15:00', '20 15:00']);
  assertEqual(slots({ today: '2026-12-22' }), []);
});
test('studyTitles: Themen der Reihe nach, dann wiederholen, zum Schluss alles', () => {
  assertEqual(planning.studyTitles(2, 'Chemie', []), ['Chemie lernen', 'Chemie lernen']);
  assertEqual(planning.studyTitles(2, 'Chemie', ['Redox', 'Säuren']), ['Chemie Redox', 'Chemie Säuren']);
  assertEqual(planning.studyTitles(4, 'Chemie', ['Redox', 'Säuren']),
    ['Chemie Redox', 'Chemie Säuren', 'Chemie Redox wiederholen', 'Chemie alles wiederholen']);
});
test('studyTitles: bei weniger Blöcken als Themen kommen mehrere zusammen, keins geht verloren', () => {
  assertEqual(planning.studyTitles(2, 'Chemie', ['Redox', 'Säuren', 'Puffer']), ['Chemie Redox, Säuren', 'Chemie Puffer']);
  assertEqual(planning.studyTitles(1, 'Chemie', ['Redox', 'Säuren']), ['Chemie Redox, Säuren']);
});
test('studyProgress: ohne Fach gibt es nichts zuzuordnen', () => {
  const open = sample({ date: '2026-12-21', kind: 'klausur', subject: 'sonstiges' });
  assertEqual(planning.studyProgress(open, [sample({ date: '2026-12-18', kind: 'lernen', subject: 'sonstiges' })]), { done: 0, total: 0 });
});
test('studyProgress: Lernblöcke des Fachs seit der letzten Prüfung im selben Fach', () => {
  const learn = (date, fields) => sample({ date, kind: 'lernen', subject: 'chemie', ...fields });
  const entries = [
    exam, sample({ date: '2026-12-08', kind: 'klausur', subject: 'chemie' }),
    learn('2026-12-07', { done: true }), learn('2026-12-10', { done: true }), learn('2026-12-18'), learn('2026-12-22'),
    learn('2026-12-18', { subject: 'mathe' }), learn('2026-12-18', { kind: 'aufgabe' }),
  ];
  assertEqual(planning.studyProgress(exam, entries), { done: 1, total: 2 });
});

// ---------- Suche ----------

test('searchEntries: alle Wörter in Titel, Notiz, Fach oder Art, ohne Groß- und Kleinschreibung und Umlaut-Tippfehler', () => {
  const entries = [
    sample({ id: 'a', title: 'Übungsblatt 4', note: 'Seite 12' }), sample({ id: 'b', title: 'Faust lesen', subject: 'deutsch' }),
    sample({ id: 'c', title: 'Klausur', subject: 'chemie', kind: 'klausur' }),
  ];
  const find = (query) => planning.searchEntries(entries, query, { subjects: DEFAULT_SUBJECTS, today: TODAY }).map((e) => e.id);
  assertEqual([find('übungs'), find('ubungsblatt'), find('SEITE 12 mathe')], [['a'], ['a'], ['a']]);
  assertEqual([find('deutsch'), find('chemie klausur'), find('faust chemie'), find('  ')], [['b'], ['c'], [], []]);
});
test('searchEntries: erst Kommendes ab heute, dann Vergangenes rückwärts', () => {
  const entries = ['2026-12-01', '2027-01-05', '2026-12-10', TODAY].map((date) => sample({ date, title: 'Gym' }));
  assertEqual(planning.searchEntries(entries, 'gym', { subjects: DEFAULT_SUBJECTS, today: TODAY }).map((e) => e.date),
    [TODAY, '2027-01-05', '2026-12-10', '2026-12-01']);
});
