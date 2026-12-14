// Bearbeiten-Fenster mit allen Feldern eines Eintrags. Löschen braucht eine Bestätigung im selben Fenster.

import { KINDS, createEntry, updateEntry } from './db.js';
import { openDialog } from './dialog.js';
import { KIND_LABELS, el } from './ui.js';
import { field, formError, select, showFormError, subjectSelect, toggle } from './forms.js';

const MAX_DURATION = 24 * 60;

function buildForm(draft, settings) {
  return el('div', { className: 'editor' }, [
    field('Titel', el('input', { attrs: { type: 'text', name: 'title', value: draft.title, required: true, autocomplete: 'off', enterkeyhint: 'done' } }), { wide: true }),
    field('Datum', el('input', { attrs: { type: 'date', name: 'date', value: draft.date, required: true } })),
    field('Uhrzeit (leer = ohne)', el('input', { attrs: { type: 'time', name: 'time', value: draft.time, step: 300 } })),
    field('Dauer in Minuten', el('input', { attrs: { type: 'number', name: 'dur', value: draft.dur, min: 0, max: MAX_DURATION, step: 5, inputmode: 'numeric' } })),
    field('Fach', subjectSelect(settings, draft.subject)),
    field('Art', select('kind', KINDS.map((kind) => [kind, KIND_LABELS[kind]]), draft.kind)),
    el('div', { className: 'field field-wide toggles' }, [
      toggle('Wichtig', 'prio', draft.prio),
      toggle('Erledigt', 'done', draft.done),
    ]),
    field('Notiz', el('textarea', { attrs: { name: 'note', rows: 3 }, text: draft.note }), { wide: true }),
    formError(),
  ]);
}

function readValues(form) {
  const value = (name) => form.querySelector(`[name="${name}"]`).value;
  const checked = (name) => form.querySelector(`[name="${name}"]`).checked;
  const dur = Number.parseInt(value('dur'), 10);
  return {
    title: value('title').trim(),
    date: value('date'),
    time: value('time'),
    dur: Number.isNaN(dur) ? 0 : dur,
    subject: value('subject'),
    kind: value('kind'),
    prio: checked('prio'),
    done: checked('done'),
    note: value('note').trim(),
  };
}

const showError = (form, message) => showFormError(form.querySelector('.form-error'), message);

/**
 * @param {{ draft: object, settings: object, onSave: (entry) => Promise<void>, onDelete: (entry) => Promise<void> }} options
 * draft ohne id = neuer Eintrag.
 */
export function openEditor({ draft, settings, onSave, onDelete }) {
  const isNew = !draft.id;
  const form = buildForm(draft, settings);

  const save = async ({ close }) => {
    try {
      const values = readValues(form);
      const entry = isNew ? createEntry(values) : updateEntry(draft, values);
      await onSave(entry);
      close('saved');
    } catch (error) {
      showError(form, `Nicht gespeichert: ${error.message}`);
    }
  };

  const remove = async ({ close }) => {
    try {
      await onDelete(draft);
      close('deleted');
    } catch (error) {
      showError(form, `Nicht gelöscht: ${error.message}`);
    }
  };

  const mainActions = () => [
    isNew ? null : { label: 'Löschen', quiet: true, onClick: askDelete },
    { label: 'Abbrechen' },
    { label: 'Speichern', primary: true, onClick: save },
  ].filter(Boolean);

  const dialog = openDialog({ title: isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten', body: form, actions: mainActions() });

  function askDelete() {
    dialog.setActions([
      { label: 'Nicht löschen', onClick: () => dialog.setActions(mainActions()) },
      { label: 'Endgültig löschen', primary: true, onClick: remove },
    ], `„${draft.title}“ wirklich löschen? Das lässt sich nicht rückgängig machen.`);
  }

  form.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
      event.preventDefault();
      save(dialog);
    }
  });
  if (isNew) form.querySelector('[name="title"]').focus();
  return dialog.closed;
}
