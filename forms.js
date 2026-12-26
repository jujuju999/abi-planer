// Formular-Bausteine für Editor, Einstellungen und Vorschaukarten. Texte nur als Textknoten.

import { isISODate } from './dates.js';
import { defaultUntil } from './planning.js';
import { el, repeatSummary } from './ui.js';

let fieldCounter = 0;

/** Beschriftetes Feld; die Beschriftung zeigt per for/id auf das Steuerelement. */
export function field(label, control, { wide = false, className = '' } = {}) {
  const id = `f-${(fieldCounter += 1)}`;
  control.id = id;
  const classes = ['field', wide && 'field-wide', className].filter(Boolean).join(' ');
  return el('div', { className: classes }, [el('label', { attrs: { for: id }, text: label }), control]);
}

export function toggle(label, name, checked) {
  return el('label', { className: 'toggle' }, [
    el('input', { attrs: { type: 'checkbox', name, checked } }),
    el('span', { text: label }),
  ]);
}

/** options: [[wert, text], …] */
export const select = (name, options, value) => el('select', { attrs: { name } }, options.map(([optionValue, text]) =>
  el('option', { attrs: { value: optionValue, selected: optionValue === value }, text })));

/** Fach-Auswahl; ein unbekanntes Fach bleibt als eigene Option erhalten. */
export function subjectSelect(settings, value, name = 'subject') {
  const options = settings.subjects.map((s) => [s.id, s.name]);
  const known = settings.subjects.some((s) => s.id === value);
  return select(name, known ? options : [...options, [value, value]], value);
}

/** Auswahl "Wiederholen"; die Werte sind die Schlüssel aus REPEAT_STEPS (planning.js). */
const REPEAT_OPTIONS = Object.freeze([
  ['', 'Einmalig'], ['day', 'Jeden Tag'], ['workday', 'Montag bis Freitag'], ['day2', 'Jeden zweiten Tag'],
  ['week', 'Jede Woche'], ['week2', 'Alle zwei Wochen'],
]);
export const repeatLabel = (repeat) => REPEAT_OPTIONS.find(([key]) => key === repeat)?.[1] ?? '';

/**
 * Felder "Wiederholen" und, solange wiederholt wird, Ende und Anzahl. Das Ende folgt dem Datum, bis man es selbst setzt.
 * @returns {{ nodes: Node[], refresh: (date: string) => void }} refresh nach jeder Änderung im Formular aufrufen
 */
export function repeatFields({ repeat, until }, abiDate) {
  const choice = select('repeat', REPEAT_OPTIONS, repeat);
  const end = el('input', { attrs: { type: 'date', name: 'until', value: until } });
  const endField = field('Wiederholen bis', end);
  const note = el('p', { className: 'repeat-note', attrs: { 'aria-live': 'polite' } });
  let isOwnEnd = until !== '';
  end.addEventListener('input', () => { isOwnEnd = true; });
  const refresh = (date) => {
    const repeats = choice.value !== '';
    endField.hidden = !repeats;
    note.hidden = !repeats;
    if (repeats && !isOwnEnd && isISODate(date)) end.value = defaultUntil(date, abiDate);
    note.textContent = repeatSummary({ date, repeat: choice.value, until: end.value }, abiDate);
  };
  return { nodes: [field('Wiederholen', choice), endField, note], refresh };
}

/** Fehlermeldung im Formular anzeigen (role=alert) und ins Bild holen. */
export function showFormError(box, message) {
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

export const formError = () => el('p', { className: 'form-error', attrs: { role: 'alert', hidden: true } });
