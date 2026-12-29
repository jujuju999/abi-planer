// calendar.js: Raster, Zeitleiste, Statistik, Countdowns.

import * as calendar from '../calendar.js';
import { assertEqual, sample, test } from './harness.js';

test('isoWeek zählt Kalenderwochen nach ISO 8601', () => {
  assertEqual(['2026-12-14', '2026-12-31', '2027-01-03', '2027-01-04'].map(calendar.isoWeek), [51, 53, 53, 1]);
});
test('weekDays liefert Montag bis Sonntag', () => {
  assertEqual(calendar.weekDays('2026-12-17'),
    ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});
test('monthGrid deckt den Monat in ganzen Wochen ab', () => {
  const december = calendar.monthGrid('2026-12-14');
  assertEqual([december.length, december[0][0], december[4][6]], [5, '2026-11-30', '2027-01-03']);
  const february = calendar.monthGrid('2027-02-10');
  assertEqual([february.length, february[0][0], february[3][6]], [4, '2027-02-01', '2027-02-28']);
});
test('stepCursor: Zurück im laufenden Zeitraum zählt wieder heute', () => {
  const today = '2026-12-26';
  assertEqual(calendar.stepCursor('week', '2026-12-28', -1, today), today);
  assertEqual(calendar.stepCursor('month', '2027-01-03', -1, today), today);
  assertEqual(calendar.stepCursor('day', '2026-12-28', -1, today), '2026-12-27', 'Tag: einfach der Vortag');
  assertEqual(calendar.stepCursor('week', today, 1, today), '2027-01-02');
  assertEqual(calendar.stepCursor('path', today, 1, today), today, 'Weg: beginnt immer heute');
  assertEqual(calendar.stepCursor('month', '2026-12-28', 1, '2026-12-30'), '2027-01-28', 'Randtage des Rasters zählen nicht');
});
test('shiftCursor blättert Tag, Woche und Monat (Monatsende wird begrenzt)', () => {
  assertEqual(calendar.shiftCursor('day', '2026-12-31', 1), '2027-01-01');
  assertEqual(calendar.shiftCursor('week', '2026-12-14', -1), '2026-12-07');
  assertEqual(calendar.shiftCursor('month', '2027-01-31', 1), '2027-02-28');
});
test('rangeFor liefert den sichtbaren Zeitraum je Ansicht', () => {
  assertEqual(calendar.rangeFor('day', '2026-12-17'), { from: '2026-12-17', to: '2026-12-17' });
  assertEqual(calendar.rangeFor('path', '2026-12-30'), { from: '2026-12-30', to: '2027-01-05' });
  assertEqual(calendar.rangeFor('week', '2026-12-17'), { from: '2026-12-14', to: '2026-12-20' });
  assertEqual(calendar.rangeFor('month', '2026-12-17'), { from: '2026-11-30', to: '2027-01-03' });
});
test('groupByDate gruppiert Einträge nach Tag', () => {
  const grouped = calendar.groupByDate([sample({ title: 'a' }), sample({ title: 'b', date: '2026-12-15' }), sample({ title: 'c' })]);
  assertEqual(Object.fromEntries(Object.entries(grouped).map(([d, list]) => [d, list.map((e) => e.title)])),
    { '2026-12-14': ['a', 'c'], '2026-12-15': ['b'] });
});
test('sortByTime: mit Uhrzeit aufsteigend, ohne Uhrzeit danach', () => {
  const list = [sample({ title: 'ohne' }), sample({ title: 'spät', time: '18:00' }), sample({ title: 'früh', time: '08:30' })];
  assertEqual(calendar.sortByTime(list).map((e) => e.title), ['früh', 'spät', 'ohne']);
  assertEqual(list[0].title, 'ohne', 'Original darf nicht verändert werden');
});
test('layoutTimeline legt Überschneidungen nebeneinander', () => {
  const a = sample({ title: 'A', time: '10:00', dur: 60 });
  const b = sample({ title: 'B', time: '10:30', dur: 60 });
  const c = sample({ title: 'C', time: '11:15', dur: 30 });
  const d = sample({ title: 'D', time: '14:00', dur: 0 });
  const layout = calendar.layoutTimeline([d, c, b, a]);
  assertEqual(layout.map((l) => [l.entry.title, l.start, l.end, l.column, l.columns]), [
    ['A', 600, 660, 0, 2], ['B', 630, 690, 1, 2], ['C', 675, 705, 0, 2], ['D', 840, 870, 0, 1],
  ]);
});
test('layoutTimeline: nichts ragt über Mitternacht hinaus', () => {
  const layout = calendar.layoutTimeline([
    sample({ title: 'Nachtschicht', time: '22:00', dur: 480 }), sample({ title: 'Kurz vor zwölf', time: '23:50', dur: 0 }),
  ]);
  assertEqual(layout.map((l) => [l.entry.title, l.start, l.end]), [['Nachtschicht', 1320, 1440], ['Kurz vor zwölf', 1410, 1440]]);
});
test('isUrgent: wichtig oder Prüfung in weniger als 7 Tagen', () => {
  const today = '2026-12-14';
  assertEqual([
    sample({ prio: true, date: '2027-02-01' }),
    sample({ kind: 'klausur', date: '2026-12-20' }),
    sample({ kind: 'klausur', date: '2026-12-21' }),
    sample({ kind: 'klausur', date: '2026-12-13' }),
    sample({ kind: 'termin', date: '2026-12-15' }),
  ].map((e) => calendar.isUrgent(e, today)), [true, true, false, false, false]);
});
test('weekStats zählt Lernblöcke je Fach und Erledigtes', () => {
  const subjects = [{ id: 'mathe', name: 'Mathe', color: '#4B4E9E' }, { id: 'chemie', name: 'Chemie', color: '#2E7F86' }];
  const stats = calendar.weekStats([
    sample({ kind: 'lernen', subject: 'chemie', dur: 45, done: true }),
    sample({ kind: 'lernen', subject: 'mathe', dur: 60 }),
    sample({ kind: 'lernen', subject: 'mathe', dur: 30, done: true }),
    sample({ kind: 'termin', subject: 'mathe' }),
  ], subjects);
  assertEqual([stats.done, stats.total], [2, 4]);
  assertEqual(stats.subjects.map((s) => [s.id, s.name, s.blocks, s.minutes, s.done]), [['mathe', 'Mathe', 2, 90, 1], ['chemie', 'Chemie', 1, 45, 1]]);
});
test('rewardSuggested: je 2 Lernblöcke eine Belohnung', () => {
  const learn = () => sample({ kind: 'lernen' });
  const reward = () => sample({ kind: 'belohnung' });
  assertEqual([
    [learn()], [learn(), learn()], [learn(), learn(), reward()], [learn(), learn(), learn(), learn(), reward()],
  ].map(calendar.rewardSuggested), [false, true, false, true]);
});
test('nextFreeSlot: nach dem letzten Eintrag, nicht vor jetzt, auf 15 Minuten gerundet', () => {
  const hours = { dayStart: 7, dayEnd: 22 };
  assertEqual(calendar.nextFreeSlot([], hours), '07:00');
  assertEqual(calendar.nextFreeSlot([sample({ time: '16:00', dur: 90 })], hours), '17:30');
  assertEqual(calendar.nextFreeSlot([], { ...hours, nowMinutes: 17 * 60 + 25 }), '17:30');
  assertEqual(calendar.nextFreeSlot([], { ...hours, nowMinutes: 21 * 60 + 50 }), '');
});
test('nextFreeSlot: ist der Tag nach dem letzten Eintrag vorbei, zählt die erste Lücke', () => {
  const hours = { dayStart: 7, dayEnd: 22, minutes: 60 };
  const kino = sample({ time: '19:30', dur: 150 });
  const mathe = sample({ time: '11:00', dur: 90 });
  assertEqual(calendar.nextFreeSlot([kino], hours), '07:00');
  assertEqual(calendar.nextFreeSlot([kino, mathe], { ...hours, nowMinutes: 10 * 60 + 20 }), '12:30');
  assertEqual(calendar.nextFreeSlot([kino, sample({ time: '08:00', dur: 0 })], { ...hours, nowMinutes: 7 * 60 + 15 }), '08:30');
  assertEqual(calendar.nextFreeSlot([sample({ time: '07:00', dur: 900 })], hours), '');
});
test('freeGaps: freie Zeiten zwischen den Einträgen, auf 15 Minuten gerundet', () => {
  const day = [sample({ time: '11:00', dur: 90 }), sample({ time: '12:00', dur: 40 }), sample({ time: '16:00', dur: 60 }), sample({ time: '' })];
  assertEqual(calendar.freeGaps(day, { from: 8 * 60, to: 18 * 60 }), [
    { start: 480, end: 660 }, { start: 765, end: 960 }, { start: 1020, end: 1080 },
  ]);
  assertEqual(calendar.freeGaps([], { from: 480, to: 470 }), []);
});
test('referenceDate: Tag = Tag, sonst frühestens heute', () => {
  assertEqual(calendar.referenceDate('day', '2026-12-20', '2026-12-14'), '2026-12-20');
  assertEqual(calendar.referenceDate('week', '2026-12-30', '2026-12-14'), '2026-12-28');
  assertEqual(calendar.referenceDate('month', '2026-12-30', '2026-12-14'), '2026-12-14');
});
test('Countdown: Prüfung 18.12.2026 08:00, jetzt 14.12.2026 17:25 → "3 T · 14 Std · 35 Min"', () => {
  const now = new Date(2026, 11, 14, 17, 25);
  const exam = { date: '2026-12-18', time: '08:00', kind: 'klausur' };
  assertEqual(calendar.examCountdown(exam, now), '3 T · 14 Std · 35 Min');
  assertEqual(calendar.examCountdown({ ...exam, time: '' }, now), '3 T · 14 Std · 35 Min');
});
test('formatCountdown: führende Nullen weg, vorbei bei vergangenem Ziel', () => {
  const target = new Date(2026, 11, 18, 8, 0);
  assertEqual(calendar.formatCountdown(target, new Date(2026, 11, 5, 3, 30)), '13 T · 4 Std · 30 Min');
  assertEqual(calendar.formatCountdown(target, new Date(2026, 11, 18, 5, 30)), '2 Std · 30 Min');
  assertEqual(calendar.formatCountdown(target, new Date(2026, 11, 18, 7, 15, 30)), '44 Min');
  assertEqual(calendar.formatCountdown(target, new Date(2026, 11, 18, 7, 59, 30)), '0 Min');
  assertEqual(calendar.formatCountdown(target, new Date(2026, 11, 18, 8, 0)), 'vorbei');
});
test('formatCountdown zählt über die Zeitumstellung ganze Tage', () => {
  const exam = calendar.dateTimeOf('2027-04-19', '08:00'); // Sommerzeit beginnt am 28.3.2027
  assertEqual(calendar.formatCountdown(exam, new Date(2027, 1, 28, 8, 0)), '50 T · 0 Std · 0 Min');
  assertEqual(calendar.formatCountdown(exam, new Date(2027, 1, 28, 9, 30)), '49 T · 22 Std · 30 Min');
  assertEqual(calendar.formatCountdown(exam, new Date(2027, 3, 18, 7, 0)), '1 T · 1 Std · 0 Min');
});
test('abiStatus: vor dem Abi läuft der Countdown', () => {
  const status = calendar.abiStatus({ abiDate: '2027-03-01', exams: [], now: new Date(2026, 11, 26, 10, 20) });
  assertEqual(status, { phase: 'before', countdown: '64 T · 21 Std · 40 Min' });
  assertEqual(calendar.abiStatus({ abiDate: '', exams: [], now: new Date(2026, 11, 26) }), { phase: 'unset' });
});
test('abiStatus: ist die erste Prüfung mit Uhrzeit eingetragen, zählt der Countdown bis zu ihr', () => {
  const exams = [sample({ kind: 'klausur', title: 'Deutsch Abi', date: '2027-01-13', time: '09:00' }), sample({ kind: 'klausur', title: 'Englisch Abi', date: '2027-01-15', time: '10:00' })];
  assertEqual(calendar.abiStatus({ abiDate: '2027-01-13', exams, now: new Date(2027, 0, 13, 7, 30) }), { phase: 'before', countdown: '1 Std · 30 Min' });
});
test('abiStatus: am ersten Prüfungstag, zwischen den Prüfungen und danach', () => {
  const exam = (title, date, time = '09:00') => sample({ kind: 'klausur', title, date, time });
  const exams = [exam('Deutsch Abi', '2027-03-01', '08:00'), exam('Mathe Abi', '2027-03-04'), exam('Chemie Abi', '2027-03-09')];
  const at = (month, day, hour, minute = 0) => calendar.abiStatus({ abiDate: '2027-03-01', exams, now: new Date(2027, month - 1, day, hour, minute) });
  assertEqual(at(3, 1, 7).phase, 'before');
  assertEqual(at(3, 1, 8, 5).phase, 'today');
  assertEqual(at(3, 2, 9), { phase: 'between', countdown: '2 T · 0 Std · 0 Min', next: exams[1], left: 2 });
  assertEqual(at(3, 4, 12).phase, 'today', 'Prüfung läuft, spätere stehen noch an');
  assertEqual(at(3, 9, 9).phase, 'today', 'Letzte Prüfung läuft');
  assertEqual(at(3, 10, 9), { phase: 'done' });
});
test('dateTimeOf: ohne Uhrzeit gilt 08:00', () => {
  assertEqual(calendar.dateTimeOf('2026-12-18', '').getTime(), new Date(2026, 11, 18, 8, 0).getTime());
  assertEqual(calendar.dateTimeOf('2026-12-18', '13:45').getTime(), new Date(2026, 11, 18, 13, 45).getTime());
});
test('splitExams: nur Klausuren, kommende aufsteigend, vergangene absteigend', () => {
  const now = new Date(2026, 11, 14, 9, 0);
  const exam = (title, date, time = '') => ({ title, date, time, kind: 'klausur' });
  const entries = [
    exam('Chemie', '2027-01-12'), exam('Info', '2026-12-18', '08:00'), exam('Heute früh', '2026-12-14'),
    exam('Heute später', '2026-12-14', '11:00'), exam('Alt', '2026-11-02'), { title: 'Lernen', date: '2026-12-15', time: '', kind: 'lernen' },
  ];
  const { upcoming, past } = calendar.splitExams(entries, now);
  assertEqual(upcoming.map((e) => e.title), ['Heute später', 'Info', 'Chemie']);
  assertEqual(past.map((e) => e.title), ['Heute früh', 'Alt']);
});

test('weeksLabel: KW eines Zeitraums für die Druck-Kopfzeile', () => {
  assertEqual(calendar.weeksLabel('2026-12-14', '2026-12-20'), 'KW 51');
  assertEqual(calendar.weeksLabel('2026-11-30', '2027-01-03'), 'KW 49–53');
  assertEqual(calendar.weeksLabel('2026-12-28', '2027-01-31'), 'KW 53–4');
});
test('daysUntilLabel: "noch X Tage", heute, morgen-Singular, vorbei', () => {
  assertEqual(calendar.daysUntilLabel('2026-12-14', '2026-12-18'), 'noch 4 Tage');
  assertEqual(calendar.daysUntilLabel('2026-12-14', '2026-12-15'), 'noch 1 Tag');
  assertEqual(calendar.daysUntilLabel('2026-12-14', '2026-12-14'), 'heute');
  assertEqual(calendar.daysUntilLabel('2026-12-14', '2026-12-01'), 'vorbei');
});
test('limitList: passt alles, wird nichts gekürzt; sonst Platz für "+n"', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  assertEqual(calendar.limitList(list, 5), { shown: list, hidden: 0 });
  assertEqual(calendar.limitList(list, 4), { shown: ['a', 'b', 'c'], hidden: 2 });
  assertEqual(calendar.limitList([], 3), { shown: [], hidden: 0 });
  assertEqual(list.length, 5);
});
