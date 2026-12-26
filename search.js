// Fenster "Suchen": alle Einträge nach Titel, Notiz, Fach oder Art durchsuchen. Ein Treffer öffnet seinen Tag.

import { openDialog } from './dialog.js';
import { searchEntries } from './planning.js';
import { KIND_LABELS, el, formatDayShort, subjectNote, subjectOf } from './ui.js';

const MAX_RESULTS = 50;
const HINT = 'Titel, Notiz, Fach oder Art, zum Beispiel „Chemie Klausur“.';

function resultRow(entry, { settings, today, onPick }) {
  const subject = subjectOf(settings, entry.subject);
  const day = entry.date.slice(0, 4) === today.slice(0, 4) ? formatDayShort(entry.date) : `${formatDayShort(entry.date)}${entry.date.slice(0, 4)}`;
  const meta = [[day, entry.time].filter(Boolean).join(' '), subjectNote(entry, subject), KIND_LABELS[entry.kind]].filter(Boolean).join(' · ');
  const classes = ['search-result', entry.date < today && 'is-past', entry.done && 'is-done'].filter(Boolean).join(' ');
  return el('li', {}, [
    el('button', { className: classes, style: { '--subject': subject.color }, attrs: { type: 'button' }, on: { click: () => onPick(entry) } }, [
      el('span', { className: 'entry-title', text: entry.title }), el('span', { className: 'entry-meta', text: meta }),
    ]),
  ]);
}

function resultNote(query, count) {
  if (query.trim() === '') return HINT;
  if (count === 0) return 'Nichts gefunden.';
  return count > MAX_RESULTS ? `Die ersten ${MAX_RESULTS} von ${count} Treffern` : `${count} Treffer`;
}

/** @param {{ entries: object[], settings: object, today: string, onPick: (entry: object) => void }} options */
export function openSearch({ entries, settings, today, onPick }) {
  const input = el('input', {
    className: 'search-input',
    attrs: { type: 'search', 'aria-label': 'Suchen', placeholder: 'Was suchst du?', autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'search' },
  });
  const note = el('p', { className: 'search-note', attrs: { 'aria-live': 'polite' }, text: HINT });
  const list = el('ul', { className: 'search-results' });
  const dialog = openDialog({ title: 'Suchen', body: el('div', { className: 'search' }, [input, note, list]), actions: [] });
  const pick = (entry) => {
    dialog.close('picked');
    onPick(entry);
  };
  const find = () => searchEntries(entries, input.value, { subjects: settings.subjects, today });

  input.addEventListener('input', () => {
    const found = find();
    note.textContent = resultNote(input.value, found.length);
    list.replaceChildren(...found.slice(0, MAX_RESULTS).map((entry) => resultRow(entry, { settings, today, onPick: pick })));
  });
  input.addEventListener('keydown', (event) => {
    const [first] = event.key === 'Enter' && !event.isComposing ? find() : [];
    if (first) pick(first);
  });
  input.focus();
  return dialog.closed;
}
