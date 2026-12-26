// parser.js: Datum, Uhrzeit, Karten der Schnelleingabe.

import * as db from '../db.js';
import * as dates from '../dates.js';
import * as parser from '../parser.js';
import { assertEqual, test } from './harness.js';
import { NOW } from './parser-cases.js';

test('toISODate formatiert lokal mit führenden Nullen', () => {
  assertEqual(dates.toISODate(new Date(2027, 2, 5)), '2027-03-05');
});
test('parseISODate lehnt unmögliche Daten ab', () => {
  assertEqual(dates.parseISODate('2027-02-30'), null);
  assertEqual(dates.parseISODate('27-3-1'), null);
  assertEqual(dates.isISODate('2028-02-29'), true);
});
test('isTime akzeptiert nur HH:MM im 24-Stunden-Format', () => {
  assertEqual(['08:00', '23:59', '00:00'].map(dates.isTime), [true, true, true]);
  assertEqual(['8:00', '24:00', '12:60', ''].map(dates.isTime), [false, false, false, false]);
});
test('daysBetween zählt Kalendertage über die Zeitumstellung hinweg', () => {
  assertEqual(dates.daysBetween('2027-03-27', '2027-03-29'), 2);
  assertEqual(dates.daysBetween('2026-12-14', '2027-03-01'), 77);
  assertEqual(dates.daysBetween('2027-03-02', '2027-03-01'), -1);
});
test('startOfWeek liefert den Montag', () => {
  assertEqual(dates.startOfWeek('2026-12-20'), '2026-12-14'); // Sonntag
  assertEqual(dates.startOfWeek('2026-12-14'), '2026-12-14'); // Montag
});
test('parseEntries liefert Einträge, die createEntry akzeptiert', () => {
  const [fields] = parser.parseEntries('Am Donnerstag muss ich auf jeden Fall Chemie Energetik lernen', NOW);
  const entry = db.createEntry(fields, 1000);
  assertEqual([entry.date, entry.title, entry.done, entry.note], ['2026-12-17', 'Chemie Energetik lernen', false, '']);
});
test('Ostern liegt in jedem Jahr am richtigen Sonntag', () => {
  const easterIn = (year) => parser.parseEntries('Ostersonntag Brunch', new Date(year, 0, 1))[0].date;
  assertEqual([2025, 2026, 2027, 2028, 2030, 2038].map(easterIn),
    ['2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16', '2030-04-21', '2038-04-25']);
});
