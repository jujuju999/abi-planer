// cards.js: Vorschaukarten der Schnelleingabe.

import * as cards from '../cards.js';
import { parseEntries } from '../parser.js';
import { assertEqual, test } from './harness.js';
import { NOW } from './parser-cases.js';

/** Text tippen: neuer Entwurf mit den erkannten Karten. */
const type = (draft, text) => cards.nextDraft(draft, text, parseEntries(text, NOW));
const shown = (draft) => cards.currentCards(draft);
const start = (text) => type(cards.EMPTY_DRAFT, text);

test('currentCards legt Änderungen über die Karten und lässt entfernte weg', () => {
  const draft = start('Mathe lernen. Kino. Gym');
  const edited = cards.removeCard(cards.editCard(draft, 0, { title: 'Bio', prio: true }), 1);
  assertEqual(shown(edited).map((c) => [c.index, c.title, c.prio]), [[0, 'Bio', true], [2, 'Gym', false]]);
  assertEqual(shown(draft)[0].title, 'Mathe lernen', 'Original bleibt unverändert');
});
test('Karten: Geändertes bleibt beim Weiterschreiben, der Rest folgt dem Text', () => {
  const edited = cards.editCard(start('Mathe lernen'), 0, { subject: 'chemie' });
  const [card] = shown(type(edited, 'Mathe lernen um 16 Uhr'));
  assertEqual([card.subject, card.time, card.title], ['chemie', '16:00', 'Mathe lernen']);
  assertEqual(shown(type(edited, 'Mathe lernen')).map((c) => c.subject), ['chemie']);
});
test('Karten: Geändertes klebt nicht an einem ganz neuen Text', () => {
  const edited = cards.editCard(start('Mathe lernen'), 0, { title: 'Chemie', subject: 'chemie' });
  const [card] = shown(type(edited, 'Freitag Kino'));
  assertEqual([card.title, card.subject], ['Kino', 'sonstiges']);
  assertEqual(type(edited, '  '), cards.EMPTY_DRAFT);
});
test('Karten: Geändertes wandert mit, wenn davor ein Satz dazukommt', () => {
  const draft = start('Mathe lernen. Kino am Freitag');
  const edited = cards.removeCard(cards.editCard(draft, 0, { dur: 90 }), 1);
  const next = type(edited, 'Morgen Zahnarzt. Mathe lernen. Kino am Freitag');
  assertEqual(shown(next).map((c) => [c.title, c.dur]), [['Zahnarzt', 0], ['Mathe lernen', 90]]);
});
test('Karten: gleiche Sätze behalten ihre eigene Änderung', () => {
  const draft = cards.editCard(start('Gym. Gym'), 1, { time: '18:00' });
  assertEqual(shown(type(draft, 'Gym. Gym. Kino')).map((c) => c.time), ['', '18:00', '']);
});
