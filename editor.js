// Bearbeiten-Fenster mit allen Feldern eines Eintrags. Löschen braucht eine Bestätigung im selben Fenster.
// Neue Einträge lassen sich wiederholen; gehört ein Eintrag zu einer Wiederholung, gelten Änderungen auf Wunsch auch für die folgenden.

import { KINDS, changedFields } from './db.js';
import { openDialog } from './dialog.js';
import { field, formError, repeatFields, select, showFormError, subjectSelect, toggle } from './forms.js';
import { KIND_LABELS, el } from './ui.js';

const MAX_DURATION = 24 * 60;

const seriesToggle = (count) => el('div', { className: 'field-wide' }, [
  toggle(count === 1 ? 'Änderungen auch für den folgenden Eintrag' : `Änderungen auch für die folgenden ${count} Einträge`, 'series', false),
]);

/** @param {{ repeat: object|null, banner: Node|null, followingCount: number }} extras */
function buildForm(draft, settings, { repeat, banner, followingCount }) {
  return el('div', { className: 'editor' }, [
    banner,
    field('Titel', el('input', { attrs: { type: 'text', name: 'title', value: draft.title, required: true, autocomplete: 'off', enterkeyhint: 'done' } }), { wide: true }),
    field('Datum', el('input', { attrs: { type: 'date', name: 'date', value: draft.date, required: true } })),
    field('Uhrzeit (leer = ohne)', el('input', { attrs: { type: 'time', name: 'time', value: draft.time, step: 300 } })),
    field('Dauer in Minuten', el('input', { attrs: { type: 'number', name: 'dur', value: draft.dur, min: 0, max: MAX_DURATION, step: 5, inputmode: 'numeric' } })),
    field('Fach', subjectSelect(settings, draft.subject)),
    field('Art', select('kind', KINDS.map((kind) => [kind, KIND_LABELS[kind]]), draft.kind)),
    ...(repeat?.nodes ?? []),
    el('div', { className: 'field field-wide toggles' }, [
      toggle('Wichtig', 'prio', draft.prio),
      toggle('Erledigt', 'done', draft.done),
    ]),
    field('Notiz', el('textarea', { attrs: { name: 'note', rows: 3 }, text: draft.note }), { wide: true }),
    followingCount > 0 ? seriesToggle(followingCount) : null,
    formError(),
  ]);
}

function readValues(form) {
  const value = (name) => form.querySelector(`[name="${name}"]`).value;
  const checked = (name) => form.querySelector(`[name="${name}"]`).checked;
  return {
    title: value('title').trim(),
    date: value('date'),
    time: value('time'),
    dur: Number.parseInt(value('dur'), 10) || 0,
    subject: value('subject'),
    kind: value('kind'),
    prio: checked('prio'),
    done: checked('done'),
    note: value('note').trim(),
  };
}

function readRepeat(form) {
  const repeat = form.querySelector('[name="repeat"]').value;
  return { repeat, until: repeat ? form.querySelector('[name="until"]').value : '' };
}

const deleteQuestion = (title, followingCount) => [
  `„${title}“ wirklich löschen?`,
  followingCount === 1 && 'Danach kommt noch ein gleicher Eintrag.',
  followingCount > 1 && `Danach kommen noch ${followingCount} gleiche Einträge.`,
].filter(Boolean).join(' ');

/** Nachfrage vor dem Löschen; bei einer Wiederholung mit der Wahl, ob auch die folgenden weg sollen. */
const deleteActions = (followingCount, { back, remove }) => [
  { label: 'Nicht löschen', onClick: back },
  ...(followingCount > 0 ? [{ label: 'Alle folgenden auch', onClick: remove(true) }] : []),
  { label: followingCount > 0 ? 'Nur diesen' : 'Löschen', primary: true, onClick: remove(false) },
];

/** Zeile über den Feldern mit einem Knopf, der erst speichert und dann weiterführt (z. B. zum Lernplan). */
const bannerRow = ({ text, label }, onClick) => el('div', { className: 'editor-banner' }, [
  el('p', { text }),
  label ? el('button', { className: 'btn', attrs: { type: 'button' }, text: label, on: { click: onClick } }) : null,
]);

/**
 * @param {{ draft: object, settings: object, onSave: (values: object, scope: { series: boolean }) => Promise<void>,
 *   onDelete?: (scope: { series: boolean }) => Promise<void>, followingCount?: number,
 *   banner?: { text: string, label?: string, onClick?: (values: object) => void } | null }} options
 * draft ohne id = neuer Eintrag. onSave bekommt alle Felder aus dem Formular, bei neuen auch `repeat` und `until`.
 * followingCount: spätere Einträge derselben Wiederholung; series: Soll es auch für sie gelten?
 */
export function openEditor({ draft, settings, onSave, onDelete, followingCount = 0, banner = null }) {
  const isNew = !draft.id;
  const repeat = isNew ? repeatFields(draft, settings.abiDate) : null;
  const form = buildForm(draft, settings, {
    repeat, followingCount, banner: banner && bannerRow(banner, () => saveThen(() => banner.onClick(read()))),
  });
  const read = () => ({ ...readValues(form), ...(isNew ? readRepeat(form) : {}) });
  const showError = (text) => showFormError(form.querySelector('.form-error'), text);

  async function saveThen(next) {
    try {
      await onSave(read(), { series: form.querySelector('[name="series"]')?.checked ?? false });
      next();
    } catch (error) {
      showError(`Nicht gespeichert: ${error.message}`);
    }
  }
  const save = ({ close }) => saveThen(() => close('saved'));

  const remove = (series) => async ({ close }) => {
    try {
      await onDelete({ series });
      close('deleted');
    } catch (error) {
      showError(`Nicht gelöscht: ${error.message}`);
    }
  };

  const askDelete = ({ setActions }) => setActions(
    deleteActions(followingCount, { back: () => setActions(mainActions), remove }), deleteQuestion(draft.title, followingCount),
  );
  const mainActions = [
    ...(isNew ? [] : [{ label: 'Löschen', quiet: true, onClick: askDelete }]),
    { label: 'Abbrechen' },
    { label: 'Speichern', primary: true, onClick: save },
  ];

  const dialog = openDialog({
    title: isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten',
    body: form,
    isDirty: () => Object.keys(changedFields(draft, read())).length > 0,
    actions: mainActions,
  });
  const refreshRepeat = () => repeat?.refresh(form.querySelector('[name="date"]').value);
  form.addEventListener('input', refreshRepeat);
  refreshRepeat();
  if (isNew) form.querySelector('[name="title"]').focus();
  return dialog.closed;
}
