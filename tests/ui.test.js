// ui.js: Texte für Listen, Kopfzeile und Meldungen (die DOM-Bausteine prüft der Blick in die App).

import * as ui from '../ui.js';
import { assertEqual, sample, test } from './harness.js';

test('formatWeekShort nennt den Monat nur einmal, wenn er gleich bleibt', () => {
  assertEqual(ui.formatWeekShort('2026-12-21', '2026-12-27'), '21.–27.12.');
  assertEqual(ui.formatWeekShort('2026-12-28', '2027-01-03'), '28.12.–3.1.');
});
test('formatDayMedium: Wochentag kurz, Monat ausgeschrieben (Leiste auf dem iPhone)', () => {
  assertEqual(ui.formatDayMedium('2026-09-24'), 'Do 24. September');
  assertEqual(ui.formatDayMedium('2027-03-01'), 'Mo 1. März');
});
test('formatTimeRange: ohne Dauer nur der Beginn, über Mitternacht läuft die Uhr weiter', () => {
  assertEqual(ui.formatTimeRange(sample({ time: '16:00', dur: 90 })), '16:00–17:30');
  assertEqual(ui.formatTimeRange(sample({ time: '23:30', dur: 60 })), '23:30–00:30');
  assertEqual([ui.formatTimeRange(sample({ time: '16:00' })), ui.formatTimeRange(sample({ dur: 60 }))], ['16:00', '']);
});
test('savedSummary: Anzahl und Tage', () => {
  const on = (...dates) => dates.map((date) => sample({ date }));
  assertEqual(ui.savedSummary(on('2026-12-17')), '1 Eintrag – Do 17.12.');
  assertEqual(ui.savedSummary(on('2026-12-17', '2026-12-17')), '2 Einträge – Do 17.12.');
  assertEqual(ui.savedSummary(on('2026-12-18', '2026-12-17')), '2 Einträge – Do 17.12. und Fr 18.12.');
  assertEqual(ui.savedSummary(on('2026-12-17', '2026-12-18', '2027-01-04')), '3 Einträge – Do 17.12. bis Mo 4.1.');
});
test('repeatSummary: wie viele Einträge es werden und wann der letzte ist', () => {
  const text = (fields) => ui.repeatSummary({ date: '2026-12-21', repeat: 'week', until: '2027-01-04', ...fields }, '2027-03-01');
  assertEqual(text(), '3 Einträge, der letzte am Mo 4.1.');
  assertEqual(text({ until: '' }), '10 Einträge, der letzte am Mo 22.2.', 'ohne Ende bis zum Abi');
  assertEqual(text({ until: '2026-12-22' }), 'Bis dahin nur dieser eine.');
  assertEqual(text({ until: '2026-12-01' }), 'Das Ende liegt vor dem ersten Tag.');
  assertEqual([text({ repeat: '' }), text({ date: '' })], ['', '']);
});
test('subjectNote lässt das Fach weg, wenn es nichts Neues sagt', () => {
  const note = (title, id, name) => ui.subjectNote(sample({ title }), { id, name });
  assertEqual(note('Faust lesen', 'deutsch', 'Deutsch (LK)'), 'Deutsch (LK)');
  assertEqual(note('Deutsch Faust lesen', 'deutsch', 'Deutsch (LK)'), '');
  assertEqual(note('Kino', 'sonstiges', 'Sonstiges'), '');
});
