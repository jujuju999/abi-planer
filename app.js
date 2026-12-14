// Start, Zustand, Kopfleiste und Aktionen. Die Ansichten liegen in views/.

import { ALL_FROM, ALL_TO, createEntry, openStore, updateEntry } from './db.js';
import { formatDateLong, parseEntries, parseISODate, toISODate } from './parser.js';
import { VIEWS, dateTimeOf, formatCountdown, rangeFor, referenceDate, shiftCursor } from './calendar.js';
import { initDialogHost, openDialog, showMessage } from './dialog.js';
import { openEditor } from './editor.js';
import { openSettings } from './settings.js';
import { initQuickEntry } from './quick-entry.js';
import { initPrinting, openPrintDialog, refreshPrintSheet } from './print.js';
import { initInstallHint, registerServiceWorker } from './pwa.js';
import { exportData, importData } from './transfer.js';
import {
  $, KIND_LABELS, el, formatDayLong, formatDuration, formatMonthYear, formatWeekRange, icon, replaceKeepingScroll, savedSummary, subjectOf,
} from './ui.js';
import { renderMonth } from './views/month.js';
import { renderWeek, weekSidebar } from './views/week.js';
import { renderExams } from './views/exams.js';
import { renderDay } from './views/day.js';

const VIEW_LABELS = Object.freeze({ month: 'Monat', week: 'Woche', day: 'Tag' });
const STEP_LABELS = Object.freeze({
  month: ['Vorheriger Monat', 'Nächster Monat'],
  week: ['Vorherige Woche', 'Nächste Woche'],
  day: ['Vorheriger Tag', 'Nächster Tag'],
});
const RENDERERS = Object.freeze({ month: renderMonth, week: renderWeek, day: renderDay });
const MINUTE_MS = 60 * 1000;
const TOAST_MS = 2800;
const FLASH_MS = 1600;

const nowMinutesOf = (date) => date.getHours() * 60 + date.getMinutes();
const initialNow = new Date();

let state = Object.freeze({
  store: null,
  settings: null,
  view: 'week',
  cursor: toISODate(initialNow),
  today: toISODate(initialNow),
  nowMinutes: nowMinutesOf(initialNow),
  now: initialNow.getTime(),
  entries: [],
  exams: [],
  showPastExams: false,
});
let loadToken = 0;
let quickEntry = null;
let toastTimer = 0;
let scrollPending = false;

/** Nach dem Öffnen eines Tages einmal zu "jetzt" bzw. zum ersten Eintrag mit Uhrzeit scrollen. */
function scrollTimelineIntoView() {
  if (!scrollPending) return;
  scrollPending = false;
  if (state.view !== 'day') return;
  const target = $('#view .now-line') ?? $('#view .block');
  if (target) target.scrollIntoView({ block: 'start', behavior: 'auto' });
  else window.scrollTo({ top: 0 });
}

function setState(changes) {
  state = Object.freeze({ ...state, ...changes });
  render();
}

// ---------- Daten ----------

async function loadEntries() {
  if (!state.store) return;
  const token = (loadToken += 1);
  const { from, to } = rangeFor(state.view, state.cursor);
  try {
    const [entries, all] = await Promise.all([state.store.getEntries(from, to), state.store.getEntries(ALL_FROM, ALL_TO)]);
    if (token !== loadToken) return;
    setState({ entries, exams: all.filter((e) => e.kind === 'klausur') });
    scrollTimelineIntoView();
  } catch (error) {
    showMessage('Laden fehlgeschlagen', `Die Einträge konnten nicht geladen werden. (${error.message})`);
  }
}

function navigate(changes) {
  const moved = (changes.view && changes.view !== state.view) || (changes.cursor && changes.cursor !== state.cursor);
  if (moved) scrollPending = true;
  setState(changes);
  loadEntries();
}

async function saveEntry(entry) {
  await state.store.putEntry(entry);
  await loadEntries();
}

async function deleteEntry(entry) {
  await state.store.deleteEntry(entry.id);
  await loadEntries();
}

async function saveSettings(settings) {
  await state.store.putSettings(settings);
  setState({ settings });
  quickEntry?.refresh();
}

// ---------- Rückmeldung nach dem Speichern ----------

function showToast(text) {
  const toast = $('#toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, TOAST_MS);
}

const REVEAL_GAP = 12;

/** Den Tag ins Bild holen: in der Wochenleiste waagrecht mittig, senkrecht der Anfang unter der Werkzeugleiste. */
function revealTarget(node) {
  const scroller = node.closest('.week-columns');
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    scroller.scrollBy({ left: rect.left - box.left - (box.width - rect.width) / 2, behavior: 'smooth' });
  }
  const top = Math.max(0, $('#toolbar').getBoundingClientRect().bottom) + REVEAL_GAP;
  const rect = node.getBoundingClientRect();
  const visible = rect.top >= top && rect.top < window.innerHeight - REVEAL_GAP * 8;
  if (!visible) window.scrollBy({ top: rect.top - top, behavior: 'smooth' });
}

/** Die gespeicherten Tage kurz aufblinken lassen (in der Tagesansicht: die Überschrift). */
function flashDates(dates) {
  const inView = [...document.querySelectorAll('#view [data-date]')].filter((node) => dates.includes(node.dataset.date));
  const targets = state.view === 'day' && dates.includes(state.cursor) ? [$('.pager-label')] : inView;
  if (targets[0]) revealTarget(targets[0]);
  targets.forEach((node) => {
    node.classList.remove('is-flashing');
    void node.offsetWidth; // Animation neu starten, falls derselbe Tag gleich noch einmal blinkt
    node.classList.add('is-flashing');
    setTimeout(() => node.classList.remove('is-flashing'), FLASH_MS);
  });
}

/** Schnelleingabe: alle Karten speichern, zum Tag springen, falls er nicht sichtbar ist, Meldung + Blinken. */
async function saveQuickEntries(entries) {
  for (const entry of entries) await state.store.putEntry(entry);
  const dates = [...new Set(entries.map((e) => e.date))].sort();
  const { from, to } = rangeFor(state.view, state.cursor);
  const visible = dates.some((date) => date >= from && date <= to);
  if (!visible) setState({ cursor: dates[0] });
  await loadEntries();
  showToast(savedSummary(entries));
  flashDates(dates);
}

/** Daten für ein Druckblatt (Monat, Woche oder Tag rund um den Cursor). */
async function loadPrintContext(kind) {
  const { from, to } = rangeFor(kind, state.cursor);
  const entries = await state.store.getEntries(from, to);
  return { cursor: state.cursor, today: state.today, now: new Date(), entries, exams: state.exams, settings: state.settings };
}

function openPrint() {
  if (!state.store || !state.settings) return;
  openPrintDialog({ cursor: state.cursor, current: state.view, loadContext: loadPrintContext });
}

/** Für Cmd+P ohne Auswahl: die sichtbare Ansicht mit den schon geladenen Einträgen. */
const currentPrintSheet = () => (state.settings
  ? { kind: state.view, context: { ...state, now: new Date() } }
  : null);

function openSettingsDialog({ focus = null } = {}) {
  if (!state.settings) return;
  openSettings({
    settings: state.settings,
    onSave: saveSettings,
    onExport: () => exportData({ store: state.store, settings: state.settings, today: state.today, notify: showToast }),
    onImport: (file) => importData({ store: state.store, settings: state.settings, file, saveSettings, reload: loadEntries }),
    focus,
  });
}

// ---------- Aktionen für die Ansichten ----------

const blankDraft = () => ({
  date: state.cursor, title: '', subject: 'sonstiges', kind: 'aufgabe', time: '', dur: 0, prio: false, done: false, note: '',
});

function openEntryEditor(draft) {
  openEditor({ draft, settings: state.settings, onSave: saveEntry, onDelete: deleteEntry });
}

async function toggleDone(entry) {
  try {
    await saveEntry(updateEntry(entry, { done: !entry.done }));
  } catch (error) {
    showMessage('Nicht gespeichert', `Der Eintrag konnte nicht geändert werden. (${error.message})`);
    render();
  }
}

function describeParsed(fields) {
  const subject = subjectOf(state.settings, fields.subject).name;
  const parts = [formatDayLong(fields.date), fields.time, formatDuration(fields.dur), subject, KIND_LABELS[fields.kind], fields.prio ? 'wichtig' : ''];
  return parts.filter(Boolean).join(' · ');
}

/** Beispielsatz antippen: Vorschau der erkannten Einträge, dann anlegen. */
function pickExample(sentence) {
  const reference = parseISODate(referenceDate(state.view, state.cursor, state.today));
  const parsed = parseEntries(sentence, reference, { subjects: state.settings.subjects });
  const body = el('div', { className: 'preview' }, [
    el('p', { className: 'preview-sentence', text: `„${sentence}“` }),
    el('ul', { className: 'preview-list' }, parsed.map((fields) => el('li', {}, [
      el('strong', { text: fields.title }), el('span', { className: 'muted', text: describeParsed(fields) }),
    ]))),
  ]);
  const create = async ({ close }) => {
    try {
      for (const fields of parsed) await state.store.putEntry(createEntry(fields));
      close('saved');
      const { from, to } = rangeFor(state.view, state.cursor);
      const first = parsed[0]?.date;
      if (first && (first < from || first > to)) navigate({ cursor: first });
      else await loadEntries();
    } catch (error) {
      showMessage('Nicht gespeichert', `Die Einträge konnten nicht angelegt werden. (${error.message})`);
    }
  };
  openDialog({
    title: parsed.length === 1 ? 'Eintrag anlegen?' : `${parsed.length} Einträge anlegen?`,
    body,
    actions: [{ label: 'Abbrechen' }, { label: 'Anlegen', primary: true, onClick: create }],
  });
}

const actions = Object.freeze({
  openDay: (iso) => navigate({ view: 'day', cursor: iso }),
  openEntry: (entry) => openEntryEditor(entry),
  newEntry: (fields) => openEntryEditor({ ...blankDraft(), ...fields }),
  toggleDone,
  pickExample,
  togglePastExams: () => setState({ showPastExams: !state.showPastExams }),
});

// ---------- Rendering ----------

/** Abi-Countdown oben (Tage, Stunden, Minuten); ohne Abi-Datum ein Button zu den Einstellungen. */
function renderHeader() {
  $('#today-label').textContent = formatDateLong(state.today);
  const countdown = $('#countdown');
  if (!state.settings) return countdown.replaceChildren();
  const { abiDate } = state.settings;
  if (!abiDate) {
    return countdown.replaceChildren(el('button', {
      className: 'btn', attrs: { type: 'button' }, text: 'Abi-Datum eintragen',
      on: { click: () => openSettingsDialog({ focus: 'abiDate' }) },
    }));
  }
  const text = formatCountdown(dateTimeOf(abiDate), new Date(state.now));
  if (text === 'vorbei') return countdown.replaceChildren(el('span', { className: 'countdown-value', text: 'Abi geschafft' }));
  return countdown.replaceChildren(
    el('span', { className: 'countdown-value', text }),
    el('small', { text: `bis zum Abi (${formatDayLong(abiDate)})` }),
  );
}

function renderSide() {
  if (!state.settings) return;
  const context = { ...state, now: new Date(state.now), showPast: state.showPastExams, actions };
  replaceKeepingScroll($('#exams'), renderExams(context));
  $('#side-extra').replaceChildren(...(state.view === 'week' ? [weekSidebar(state.entries, state.settings)] : []));
}

// Tag: auf dem iPhone ohne Jahr, damit das Datum nicht abgeschnitten wird (Umschaltung in phone.css).
function pagerLabelParts() {
  if (state.view !== 'day') return [toolbarLabel()];
  return [
    el('span', { className: 'label-long', text: toolbarLabel() }),
    el('span', { className: 'label-short', text: formatDayLong(state.cursor) }),
  ];
}

function toolbarLabel() {
  if (state.view === 'day') return formatDateLong(state.cursor);
  if (state.view === 'week') {
    const { from, to } = rangeFor('week', state.cursor);
    return formatWeekRange(from, to);
  }
  return formatMonthYear(state.cursor);
}

function renderToolbar() {
  const [prevLabel, nextLabel] = STEP_LABELS[state.view];
  const step = (direction) => navigate({ cursor: shiftCursor(state.view, state.cursor, direction) });
  $('#toolbar').replaceChildren(
    el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': 'Ansicht' } }, VIEWS.map((view) => el('button', {
      attrs: { type: 'button', 'aria-pressed': view === state.view },
      text: VIEW_LABELS[view],
      on: { click: () => navigate({ view }) },
    }))),
    el('div', { className: 'pager' }, [
      el('button', { className: 'icon-btn', attrs: { type: 'button', 'aria-label': prevLabel, title: prevLabel }, on: { click: () => step(-1) } }, [icon('chevron-left')]),
      el('h2', { className: 'pager-label', attrs: { 'aria-live': 'polite' } }, pagerLabelParts()),
      el('button', { className: 'icon-btn', attrs: { type: 'button', 'aria-label': nextLabel, title: nextLabel }, on: { click: () => step(1) } }, [icon('chevron-right')]),
    ]),
    el('button', {
      className: 'btn btn-today',
      attrs: { type: 'button', 'aria-pressed': state.cursor === state.today },
      text: 'Heute',
      on: { click: () => navigate({ cursor: state.today }) },
    }),
  );
}

/** iPhone: Tab-Leiste unten (ab 600 px ausgeblendet, dort gibt es die Umschalter oben). */
function renderTabbar() {
  $('#tabbar').replaceChildren(...VIEWS.map((view) => el('button', {
    className: 'tab',
    attrs: { type: 'button', 'aria-pressed': view === state.view },
    on: { click: () => navigate({ view }) },
  }, [icon(`view-${view}`), el('span', { text: VIEW_LABELS[view] })])));
}

function renderView() {
  if (!state.settings) return;
  const view = RENDERERS[state.view]({ ...state, now: new Date(state.now), actions });
  replaceKeepingScroll($('#view'), view);
}

function render() {
  renderHeader();
  renderToolbar();
  renderTabbar();
  renderSide();
  renderView();
  refreshPrintSheet();
}

// ---------- Start ----------

function refreshClock() {
  const now = new Date();
  const today = toISODate(now);
  const dayChanged = today !== state.today;
  setState({ today, nowMinutes: nowMinutesOf(now), now: now.getTime(), ...(dayChanged && state.cursor === state.today ? { cursor: today } : {}) });
  if (dayChanged) loadEntries();
}

function isTyping(target) {
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || $('#dialog').open;
}

function bindEvents() {
  $('#add-entry').addEventListener('click', () => actions.newEntry({}));
  $('#open-settings').addEventListener('click', () => openSettingsDialog());
  $('#open-print').addEventListener('click', openPrint);
  initPrinting(currentPrintSheet);
  quickEntry = initQuickEntry({ root: $('#quick'), getSettings: () => state.settings, saveEntries: saveQuickEntries });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshClock();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') refreshClock();
  }, MINUTE_MS);
  document.addEventListener('keydown', (event) => {
    if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'ArrowLeft') navigate({ cursor: shiftCursor(state.view, state.cursor, -1) });
    if (event.key === 'ArrowRight') navigate({ cursor: shiftCursor(state.view, state.cursor, 1) });
    if (event.key === 't') navigate({ cursor: state.today });
  });
}

/** Neue Version liegt bereit: Hinweis zeigen, ein Tipp schaltet um und lädt neu. */
function offerUpdate(apply) {
  const button = $('#update-apply');
  button.onclick = () => {
    button.disabled = true;
    apply();
  };
  $('#update-bar').hidden = false;
}

async function init() {
  initDialogHost();
  bindEvents();
  initInstallHint($('#install-hint'));
  registerServiceWorker({ onUpdate: offerUpdate, onError: showToast });
  render();
  try {
    const store = await openStore();
    const settings = await store.getSettings();
    setState({ store, settings });
    quickEntry.refresh();
    await loadEntries();
  } catch (error) {
    showMessage('Speicher nicht verfügbar', `Deine Daten können gerade nicht geladen werden. (${error.message})`);
  }
}

init();
