// Einstellungs-Fenster: Abi-Datum, Stunden der Tagesansicht, Fächer (Name und Farbe).

import { DEFAULT_SUBJECTS, updateSettings } from './db.js';
import { openDialog } from './dialog.js';
import { field, formError, select, showFormError } from './forms.js';
import { el, icon } from './ui.js';

const pad2 = (n) => String(n).padStart(2, '0');
const hourOptions = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), `${pad2(from + i)}:00`]);

function subjectRow(subject) {
  return el('li', { className: 'subject-row', dataset: { id: subject.id } }, [
    el('input', {
      className: 'subject-color',
      attrs: { type: 'color', name: 'color', value: subject.color.toLowerCase(), 'aria-label': `Farbe für ${subject.name}` },
    }),
    el('input', {
      className: 'subject-name',
      attrs: { type: 'text', name: 'name', value: subject.name, autocomplete: 'off', 'aria-label': 'Name des Fachs' },
    }),
  ]);
}

function buildForm(settings) {
  return el('div', { className: 'editor settings' }, [
    field('Erste Abiprüfung (Beginn 08:00, leer = noch offen)', el('input', { attrs: { type: 'date', name: 'abiDate', value: settings.abiDate } }), { wide: true }),
    field('Tagesansicht ab', select('dayStart', hourOptions(0, 23), String(settings.dayStart))),
    field('bis', select('dayEnd', hourOptions(1, 24), String(settings.dayEnd))),
    el('div', { className: 'field field-wide' }, [
      el('span', { className: 'field-label', text: 'Fächer' }),
      el('p', { className: 'field-hint', text: 'Rot ist für Wichtiges reserviert und als Fachfarbe nicht erlaubt.' }),
      el('ul', { className: 'subject-list' }, settings.subjects.map(subjectRow)),
    ]),
    formError(),
  ]);
}

/** Bereich "Daten": Sicherung über das Teilen-Menü, Import aus einer Datei. */
function dataSection({ onExport, onImport }) {
  const picker = el('input', {
    className: 'visually-hidden',
    attrs: { type: 'file', accept: '.json,application/json', tabindex: '-1', 'aria-hidden': 'true' },
    on: { change: () => { if (picker.files[0]) onImport(picker.files[0]); } },
  });
  return el('div', { className: 'field field-wide data-section' }, [
    el('span', { className: 'field-label', text: 'Daten' }),
    el('p', { className: 'field-hint', text: 'Alles liegt nur auf diesem Gerät. Die Sicherung ist eine JSON-Datei, z. B. für AirDrop oder „Dateien“. Beim Import gewinnt je Eintrag der neuere Stand.' }),
    el('div', { className: 'data-actions' }, [
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: onExport } }, [icon('upload', 'icon icon-sm'), 'Daten exportieren']),
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: () => picker.click() } }, [icon('download', 'icon icon-sm'), 'Daten importieren']),
      picker,
    ]),
  ]);
}

function readValues(form, settings) {
  const value = (name) => form.querySelector(`[name="${name}"]`).value;
  const subjects = [...form.querySelectorAll('.subject-row')].map((row) => {
    const original = settings.subjects.find((s) => s.id === row.dataset.id);
    return {
      ...original,
      name: row.querySelector('[name="name"]').value.trim(),
      color: row.querySelector('[name="color"]').value.toUpperCase(),
    };
  });
  return {
    abiDate: value('abiDate'),
    dayStart: Number(value('dayStart')),
    dayEnd: Number(value('dayEnd')),
    subjects,
  };
}

/** Setzt nur die Fächerfarben im Formular auf den Standard zurück (gespeichert wird erst mit "Speichern"). */
function resetColors(form) {
  form.querySelectorAll('.subject-row').forEach((row) => {
    const standard = DEFAULT_SUBJECTS.find((s) => s.id === row.dataset.id);
    if (standard) row.querySelector('[name="color"]').value = standard.color.toLowerCase();
  });
}

/**
 * @param {{ settings: object, onSave: (settings: object) => Promise<void>, onExport: () => void,
 *   onImport: (file: File) => void, focus?: string|null }} options
 * focus: Name eines Feldes, das beim Öffnen den Fokus bekommt (z. B. 'abiDate').
 */
export function openSettings({ settings, onSave, onExport, onImport, focus = null }) {
  const form = buildForm(settings);
  form.append(dataSection({ onExport, onImport }));
  const save = async ({ close }) => {
    try {
      await onSave(updateSettings(settings, readValues(form, settings)));
      close('saved');
    } catch (error) {
      showFormError(form.querySelector('.form-error'), `Nicht gespeichert: ${error.message}`);
    }
  };
  const dialog = openDialog({
    title: 'Einstellungen',
    body: form,
    actions: [
      { label: 'Standardfarben', quiet: true, onClick: () => resetColors(form) },
      { label: 'Abbrechen' },
      { label: 'Speichern', primary: true, onClick: save },
    ],
  });
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
      event.preventDefault();
      save(dialog);
    }
  });
  if (focus) form.querySelector(`[name="${focus}"]`)?.focus();
  return dialog.closed;
}
