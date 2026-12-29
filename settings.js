// Einstellungs-Fenster: Abi-Datum, Stunden der Tagesansicht, Fächer (Name und Farbe), Abgleich, Sicherung und Tastenkürzel.

import { DEFAULT_SUBJECTS, updateSettings } from './db.js';
import { openDialog } from './dialog.js';
import { field, formError, select, showFormError } from './forms.js';
import { syncSection } from './sync-ui.js';
import { el, icon } from './ui.js';

const SHORTCUTS = Object.freeze([
  ['E', 'Eingabefeld'], ['N', 'neuer Eintrag'], ['S', 'suchen'], ['T', 'heute'], ['← →', 'blättern'], ['⌘ Z', 'rückgängig'],
]);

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

/** Setzt nur die Farben im Formular auf den Standard zurück (gespeichert wird erst mit "Speichern"). */
function resetColors(rows) {
  rows.forEach((row) => {
    const standard = DEFAULT_SUBJECTS.find((s) => s.id === row.dataset.id);
    if (standard) row.querySelector('[name="color"]').value = standard.color.toLowerCase();
  });
}

function buildForm(settings) {
  const rows = settings.subjects.map(subjectRow);
  return el('div', { className: 'editor settings' }, [
    field('Erste Abiprüfung (leer = noch offen)', el('input', { attrs: { type: 'date', name: 'abiDate', value: settings.abiDate } }), { wide: true }),
    field('Tagesansicht ab', select('dayStart', hourOptions(0, 23), String(settings.dayStart))),
    field('bis', select('dayEnd', hourOptions(1, 24), String(settings.dayEnd))),
    el('div', { className: 'field field-wide' }, [
      el('span', { className: 'field-label', text: 'Fächer' }),
      el('p', { className: 'field-hint', text: 'Rot ist für Wichtiges reserviert und als Fachfarbe nicht erlaubt.' }),
      el('ul', { className: 'subject-list' }, rows),
      el('button', { className: 'btn subject-reset', attrs: { type: 'button' }, text: 'Standardfarben', on: { click: () => resetColors(rows) } }),
    ]),
    formError(),
  ]);
}

/** Bereich "Daten": Sicherung über das Teilen-Menü, Import aus einer Datei. */
function dataSection({ onExport, onImport }) {
  const picker = el('input', {
    attrs: { type: 'file', accept: '.json,application/json', hidden: true },
    on: { change: () => { if (picker.files[0]) onImport(picker.files[0]); } },
  });
  return el('div', { className: 'field field-wide settings-section' }, [
    el('span', { className: 'field-label', text: 'Daten' }),
    el('p', { className: 'field-hint', text: 'Die Sicherung ist eine JSON-Datei, z. B. für AirDrop oder „Dateien“. Beim Import gewinnt je Eintrag der neuere Stand.' }),
    el('div', { className: 'data-actions' }, [
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: onExport } }, [icon('upload', 'icon icon-sm'), 'Daten exportieren']),
      el('button', { className: 'btn', attrs: { type: 'button' }, on: { click: () => picker.click() } }, [icon('download', 'icon icon-sm'), 'Daten importieren']),
      picker,
    ]),
  ]);
}

/** Tastenkürzel; nur auf Geräten mit Maus oder Trackpad zu sehen (forms.css). */
const shortcutSection = () => el('div', { className: 'field field-wide settings-section shortcuts' }, [
  el('span', { className: 'field-label', text: 'Tastatur' }),
  el('ul', {}, SHORTCUTS.map(([keys, text]) => el('li', {}, [el('kbd', { text: keys }), text]))),
]);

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

/**
 * @param {{ getSettings: () => object, sync: object|null, onSave: (settings: object) => Promise<void>, onExport: () => void,
 *   onImport: (file: File) => void, focus?: string|null }} options
 * sync: Abgleich aus sync.js, null im Ersatzspeicher. focus: Name eines Feldes, das beim Öffnen den Fokus bekommt (z. B. 'abiDate'),
 *   oder 'sync': Das Fenster zeigt gleich den Bereich "Abgleich".
 */
export function openSettings({ getSettings, sync, onSave, onExport, onImport, focus = null }) {
  const settings = getSettings();
  const form = buildForm(settings);
  const showError = (text) => showFormError(form.querySelector('.form-error'), text);
  const changes = () => Object.fromEntries(Object.entries(readValues(form, settings))
    .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(settings[key])));
  const isDirty = () => Object.keys(changes()).length > 0;
  /** Export und Import arbeiten mit den gespeicherten Einstellungen, nicht mit denen im Formular. */
  const whenSaved = (work) => (...args) => (isDirty() ? showError('Speichere zuerst deine Änderungen.') : work(...args));
  const syncArea = sync && syncSection(sync);
  form.append(...(syncArea ? [syncArea.node] : []), dataSection({ onExport: whenSaved(onExport), onImport: whenSaved(onImport) }), shortcutSection());
  const save = async ({ close }) => {
    try {
      // Nur das Geänderte speichern: Inzwischen können neuere Einstellungen von einem anderen Gerät da sein.
      if (isDirty()) await onSave(updateSettings(getSettings(), changes()));
      close('saved');
    } catch (error) {
      showError(`Nicht gespeichert: ${error.message}`);
    }
  };
  const dialog = openDialog({
    title: 'Einstellungen',
    body: form,
    isDirty,
    actions: [
      { label: 'Abbrechen' },
      { label: 'Speichern', primary: true, onClick: save },
    ],
  });
  if (focus === 'sync') syncArea?.ready.then(() => syncArea.node.scrollIntoView({ block: 'start' }));
  else if (focus) form.querySelector(`[name="${focus}"]`)?.focus();
  dialog.closed.then(() => syncArea?.stop());
  return dialog.closed;
}
