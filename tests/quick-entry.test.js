// quick-entry.js: Reihenfolge beim Eintragen (den Entwurf der Karten prüft cards.test.js).

import { DEFAULT_SETTINGS } from '../db.js';
import { initQuickEntry } from '../quick-entry.js';
import { assertEqual, test } from './harness.js';

const pressEnter = (field) => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

/** Eingabefeld ohne App: `saveEntries` steht für das Speichern. */
function setUp(saveEntries) {
  const root = document.createElement('div');
  initQuickEntry({ root, getSettings: () => DEFAULT_SETTINGS, saveEntries: (...args) => saveEntries(root, ...args) });
  const field = root.querySelector('textarea');
  field.value = 'Morgen um 15 Uhr Mathe üben';
  return { root, field };
}

const cardCount = (root) => root.querySelectorAll('.quick-card').length;

test('Eintragen: gespeichert wird mit offener Vorschau, gezeigt wird die Stelle erst, wenn sie weg ist', async () => {
  const seen = [];
  const { field } = setUp(async (root, entries, onSaved) => {
    seen.push(`${entries[0].title}: ${cardCount(root)} Karte`);
    onSaved();
    seen.push(`danach ${cardCount(root)}, Feld „${root.querySelector('textarea').value}“`);
  });
  pressEnter(field);
  assertEqual(seen, ['Mathe üben: 1 Karte', 'danach 0, Feld „“']);
});

test('Eintragen: geht das Speichern schief, bleiben Text und Vorschau stehen', async () => {
  const { root, field } = setUp(async () => { throw new Error('Speicher voll'); });
  pressEnter(field);
  await new Promise((resolve) => { setTimeout(resolve); });
  assertEqual([cardCount(root), field.value], [1, 'Morgen um 15 Uhr Mathe üben']);
  assertEqual(root.querySelector('[role="alert"]')?.textContent.trim(), 'Nicht gespeichert: Speicher voll');
});

test('Eintragen: geht erst nach dem Speichern etwas schief, meldet es die App und niemand liest „Nicht gespeichert“', async () => {
  const { root, field } = setUp(async (_, entries, onSaved) => { onSaved(); throw new Error('Anzeige kaputt'); });
  const reported = new Promise((resolve) => {
    window.addEventListener('unhandledrejection', (event) => { event.preventDefault(); resolve(event.reason.message); }, { once: true });
    setTimeout(resolve, 200, 'nichts gemeldet');
  });
  pressEnter(field);
  assertEqual(await reported, 'Anzeige kaputt');
  assertEqual([cardCount(root), field.value, root.querySelector('[role="alert"]')?.textContent ?? ''], [0, '', '']);
});
