// actions.js: Reihenfolge beim Eintragen. Der Rest öffnet Fenster und zeichnet die Seite.

import { createActions } from '../actions.js';
import { assertEqual, sample, test } from './harness.js';

/** Merkt sich die Schritte und hält an, sobald die Stelle gezeigt werden soll, denn dafür bräuchte es die ganze Seite. */
function recordSteps() {
  const steps = [];
  const { add } = createActions({
    planner: { commit: async ({ put }) => { steps.push(`speichern: ${put[0].title}`); } },
    getState: () => { steps.push('zeigen'); throw new Error('angehalten'); },
  });
  return { steps, add: (...args) => add(...args).catch(() => {}) };
}

test('Eintragen: erst speichern, dann die Vorschau leeren, dann die Stelle zeigen', async () => {
  const { steps, add } = recordSteps();
  await add([sample({ title: 'Mathe üben' })], () => steps.push('leeren'));
  assertEqual(steps, ['speichern: Mathe üben', 'leeren', 'zeigen']);
});

test('Eintragen: ohne Vorschau (Fenster, Lernplan) geht es genauso', async () => {
  const { steps, add } = recordSteps();
  await add([sample({ title: 'Chemie üben' })]);
  assertEqual(steps, ['speichern: Chemie üben', 'zeigen']);
});
