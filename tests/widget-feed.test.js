// widget-feed.js: was das Widget auf dem iPhone zu sehen bekommt.

import { widgetEntries } from '../widget-feed.js';
import { assertEqual, sample, test } from './harness.js';

const TODAY = '2026-12-30';
const titles = (entries) => widgetEntries(entries, TODAY).map(({ title }) => title);

test('widgetEntries: nur Titel und Zeiten, keine Notiz, kein Fach, keine Art', () => {
  const entry = sample({ date: TODAY, time: '08:00', dur: 60, title: 'Listening', note: 'geheim', subject: 'englisch', kind: 'lernen', prio: true });
  assertEqual(widgetEntries([entry], TODAY), [{ date: TODAY, time: '08:00', dur: 60, title: 'Listening' }]);
});
test('widgetEntries: offene Einträge von heute bis in zwei Wochen, nichts Vergangenes und nichts Erledigtes', () => {
  const on = (date, fields) => sample({ date, title: date, ...fields });
  const entries = [on('2026-12-29'), on(TODAY), on('2027-01-13'), on('2027-01-14'), on(TODAY, { title: 'erledigt', done: true })];
  assertEqual(titles(entries), [TODAY, '2027-01-13']);
});
test('widgetEntries: nach Tag und Uhrzeit, ohne Uhrzeit am Ende des Tages', () => {
  assertEqual(titles([
    sample({ date: '2026-12-31', time: '07:30', title: 'Morgen' }), sample({ date: TODAY, title: 'Irgendwann' }),
    sample({ date: TODAY, time: '15:00', title: 'Nachmittag' }), sample({ date: TODAY, time: '08:00', title: 'Früh' }),
  ]), ['Früh', 'Nachmittag', 'Irgendwann', 'Morgen']);
});
test('widgetEntries: höchstens 200 Einträge und 80 Zeichen je Titel, die frühesten zuerst', () => {
  const many = Array.from({ length: 250 }, (_, i) => sample({ date: i < 100 ? '2027-01-02' : TODAY, title: `Nr. ${i} ${'ä'.repeat(90)}` }));
  const kept = widgetEntries(many, TODAY);
  assertEqual([kept.length, kept.filter(({ date }) => date === TODAY).length, Math.max(...kept.map(({ title }) => title.length))], [200, 150, 80]);
});
