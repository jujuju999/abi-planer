// Drucken: Auswahl Monat / Woche / Tag, Druckblatt aufbauen, Seitenformat setzen, window.print().
// Ohne Auswahl (z. B. Cmd+P) wird die gerade sichtbare Ansicht gedruckt: das Blatt wird bei jedem Zeichnen mitgeführt.

import { rangeFor, weeksLabel } from './calendar.js';
import { openDialog } from './dialog.js';
import { formatDateLong } from './parser.js';
import { $, el, formatMonthYear, formatWeekRange } from './ui.js';
import { PRINT_BUILDERS, PRINT_ORIENTATION } from './views/print.js';

const ORIENTATION_LABELS = Object.freeze({ landscape: 'A4 quer', portrait: 'A4 hoch' });
const PAGE_MARGIN = '10mm';

// Im Fenster gewähltes Blatt bleibt bis nach dem Druck stehen (sonst überschreibt es das minütliche Neuzeichnen).
let pinned = false;
let currentSheet = () => null;

/** Druckblatt einsetzen und das Seitenformat (quer/hoch) für den Druck festlegen. */
export function prepareSheet(kind, context) {
  $('#print-root').replaceChildren(PRINT_BUILDERS[kind](context));
  $('#print-page').textContent = `@page { size: A4 ${PRINT_ORIENTATION[kind]}; margin: ${PAGE_MARGIN}; }`;
}

function choiceLabel(kind, cursor) {
  if (kind === 'month') return ['Monat', formatMonthYear(cursor)];
  if (kind === 'day') return ['Tag', formatDateLong(cursor)];
  const { from, to } = rangeFor('week', cursor);
  return ['Woche', `${weeksLabel(from, to)} · ${formatWeekRange(from, to)}`];
}

function choiceButton(kind, { cursor, current, onPick }) {
  const [name, range] = choiceLabel(kind, cursor);
  return el('li', {}, [el('button', {
    className: kind === current ? 'print-choice is-current' : 'print-choice',
    attrs: { type: 'button' },
    on: { click: () => onPick(kind) },
  }, [
    el('strong', { text: name }),
    el('span', { text: range }),
    el('small', { text: ORIENTATION_LABELS[PRINT_ORIENTATION[kind]] }),
  ])]);
}

/**
 * Auswahlfenster. loadContext(kind) liefert die Daten für das Blatt (Einträge des Zeitraums usw.).
 * @param {{ cursor: string, current: string, loadContext: (kind: string) => Promise<object> }} options
 */
export function openPrintDialog({ cursor, current, loadContext }) {
  let dialog = null;
  const error = el('p', { className: 'form-error', attrs: { role: 'alert', hidden: true } });
  const onPick = async (kind) => {
    try {
      prepareSheet(kind, await loadContext(kind));
      pinned = true;
      dialog.close('print');
      // Erst nach dem Schließen drucken, sonst erscheint das Fenster im Druck-Zeitpunkt noch auf dem Bildschirm.
      requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    } catch (err) {
      error.textContent = `Drucken nicht möglich: ${err.message}`;
      error.hidden = false;
    }
  };
  const body = el('div', { className: 'print-dialog' }, [
    el('p', { className: 'muted', text: 'Was soll aufs Papier?' }),
    el('ul', { className: 'print-choices' }, ['month', 'week', 'day'].map((kind) => choiceButton(kind, { cursor, current, onPick }))),
    error,
  ]);
  dialog = openDialog({ title: 'Drucken', body, actions: [{ label: 'Abbrechen' }] });
  return dialog.closed;
}

/** Ohne Auswahl im Fenster liegt immer die sichtbare Ansicht bereit (Cmd+P, Teilen-Menü auf dem iPad). */
export function refreshPrintSheet() {
  if (pinned) return;
  const sheet = currentSheet();
  if (sheet) prepareSheet(sheet.kind, sheet.context);
}

/** @param {() => { kind: string, context: object } | null} getSheet */
export function initPrinting(getSheet) {
  currentSheet = getSheet;
  window.addEventListener('beforeprint', refreshPrintSheet);
  window.addEventListener('afterprint', () => {
    pinned = false;
    refreshPrintSheet();
  });
}
