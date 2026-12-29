// path.js: Stationen im Weg – was dran ist, wie sie aussehen, wo sie liegen.

import * as path from '../path.js';
import { assertEqual, sample, test } from './harness.js';

const TODAY = '2026-12-30';
const at = (nowMinutes) => ({ today: TODAY, nowMinutes });
const block = (title, time, fields = {}) => sample({ id: title, title, time, date: TODAY, dur: 45, kind: 'lernen', subject: 'englisch', ...fields });
const TEN = 10 * 60;

test('currentStation: was gerade läuft, sonst die nächste offene', () => {
  const day = [block('Reading', '09:00', { dur: 60 }), block('Summary', '10:15', { dur: 30 }), block('Comment', '11:45')];
  const now = (minutes, list = day) => path.currentStation(list, at(minutes))?.title ?? null;
  assertEqual([now(TEN - 5), now(TEN + 5), now(TEN + 20), now(TEN + 60)], ['Reading', 'Summary', 'Summary', 'Comment']);
  assertEqual(now(TEN + 20, day.map((e) => ({ ...e, done: e.title === 'Summary' }))), 'Comment', 'Abgehaktes ist nicht mehr dran');
});
test('currentStation: ohne Uhrzeit kommt am Tagesende, dann der nächste Tag; Vergangenes nie', () => {
  const list = [
    block('Gestern', '09:00', { date: '2026-12-29' }), block('Morgen', '08:00', { date: '2026-12-31' }),
    block('Irgendwann', ''), block('Früh', '08:00'),
  ];
  assertEqual(path.currentStation(list, at(TEN)).title, 'Irgendwann');
  assertEqual(path.currentStation(list.filter((e) => e.title !== 'Irgendwann'), at(TEN)).title, 'Morgen');
  assertEqual(path.currentStation(list.map((e) => ({ ...e, done: true })), at(TEN)), null);
});
test('stationState: erledigt, jetzt, verpasst, offen', () => {
  const [early, running, later] = [block('A', '08:00'), block('B', '09:45'), block('C', '11:00')];
  const context = { ...at(TEN), current: running };
  assertEqual([early, running, later, { ...early, done: true }, block('D', '')].map((e) => path.stationState(e, context)), ['missed', 'now', 'open', 'done', 'open']);
  assertEqual(path.stationState(block('Kurz', '09:50', { dur: 0 }), context), 'open', 'ohne Dauer zählt eine Viertelstunde');
});
test('minutesLeft: Rest der laufenden Station, vorher null', () => {
  assertEqual(path.minutesLeft(block('A', '09:45'), at(TEN)), 30);
  assertEqual(path.minutesLeft(block('A', '10:15'), at(TEN)), null);
  assertEqual(path.minutesLeft(block('A', '09:55', { dur: 0 }), at(TEN)), 0);
  assertEqual(path.minutesLeft(block('A', '09:45', { date: '2026-12-31' }), at(TEN)), null);
});
test('stationSize: Prüfungen groß, Pausen klein', () => {
  const size = (kind, title) => path.stationSize(sample({ kind, title }));
  assertEqual([size('klausur', 'Deutsch Abi'), size('termin', 'Pause mit Snack'), size('termin', 'Mittagessen'), size('termin', 'Gym'), size('lernen', 'Pausen in Texten')],
    ['large', 'small', 'small', 'normal', 'normal']);
});
test('stationIcon: nach dem Titel, Prüfung und Belohnung behalten ihres', () => {
  const icon = (title, kind = 'lernen') => path.stationIcon(sample({ kind, title }));
  assertEqual(['Englisch: Listening', 'Reading', 'Klute: drei Absätze zur Sprache', 'Gym', 'Pause', 'Vokabeln'].map((title) => icon(title)),
    ['headphones', 'book', 'pen', 'dumbbell', 'cup', null]);
  assertEqual([icon('Essen gehen', 'belohnung'), icon('Reading Klausur', 'klausur'), icon('Gymnasium anrufen', 'aufgabe')], [null, null, null]);
});
test('layoutPath: Tage in Reihenfolge, Höhe je Größe, die Kurve läuft über den Pokal weiter', () => {
  const days = path.layoutPath([block('B', '10:00', { done: true }), block('A', '08:00'), block('C', '08:00', { date: '2026-12-31' })]);
  assertEqual(days.map((d) => [d.date, d.stations.map((s) => s.entry.title), d.done, d.total]), [[TODAY, ['A', 'B'], 1, 2], ['2026-12-31', ['C'], 0, 1]]);
  assertEqual(days[0].stations.map((s) => s.y), [92 + 53, 92 + 106 + 53]);
  assertEqual([days[0].trophy.y, days[0].height], [92 + 212 + 52, 92 + 212 + 104 + 28]);
  const x = (n) => Math.round(50 + 27 * Math.cos(0.6 * n));
  assertEqual([...days[0].stations, days[0].trophy, ...days[1].stations].map((p) => Math.round(p.x)), [x(0), x(1), x(2), x(3)]);
});
test('bannerSubjects: Prüfung vor Lernzeit, nicht zweimal dieselbe Farbe, sonst neutral', () => {
  const day = (...entries) => ({ stations: entries.map((entry) => ({ entry })) });
  const learn = (subject, dur) => sample({ kind: 'lernen', subject, dur });
  assertEqual(path.bannerSubjects([
    day(learn('englisch', 180), learn('deutsch', 120)),
    day(learn('englisch', 180), learn('deutsch', 120)),
    day(sample({ kind: 'klausur', subject: 'deutsch' }), learn('englisch', 60)),
    day(sample({ kind: 'termin', subject: 'sonstiges' })),
  ]), ['englisch', 'deutsch', 'deutsch', 'sonstiges']);
});
test('stationLine: 42 % der Höhe, bei wenig Höhe immer mit Abstand unter Kopf und Banner', () => {
  assertEqual(path.stationLine(852, 128), 852 * 0.42, 'iPhone hochkant');
  assertEqual(path.stationLine(900, 133), 900 * 0.42, 'Mac');
  assertEqual(path.stationLine(390, 133), 133 + 64, 'iPhone quer: 42 % lägen halb unter dem Banner');
});
test('curvePath: geht durch jeden Punkt, ein einzelner ergibt nichts', () => {
  assertEqual(path.curvePath([{ x: 1, y: 1 }]), '');
  const d = path.curvePath([{ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 200 }]);
  assertEqual([d.startsWith('M0 0C'), d.includes('50 100C'), d.endsWith(' 0 200')], [true, true, true]);
});
