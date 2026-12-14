// Formular-Bausteine für Editor, Einstellungen und Vorschaukarten. Texte nur als Textknoten.

import { el } from './ui.js';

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

/** Fehlermeldung im Formular anzeigen (role=alert) und ins Bild holen. */
export function showFormError(box, message) {
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

export const formError = () => el('p', { className: 'form-error', attrs: { role: 'alert', hidden: true } });
