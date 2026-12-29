// Start, Zustand und Navigation. Kopfleiste in header.js, Änderungen an Einträgen in actions.js, Ansichten in views/.

import { createActions } from './actions.js';
import { backupReminder } from './backup.js';
import { rangeFor, stepCursor } from './calendar.js';
import { toISODate } from './dates.js';
import { openStore } from './db.js';
import { initDialogHost, openDialog, showMessage } from './dialog.js';
import { centerToday, highlight, scrollToCurrentStation, scrollToTimelineFocus, scrollToViewStart, showToast } from './feedback.js';
import { readFlag, writeFlag } from './flags.js';
import { announcePeriod, renderCountdown, renderDate, renderTabbar, renderToolbar } from './header.js';
import { initPathScroll } from './path-scroll.js';
import { createPlanner } from './planner.js';
import { initPrinting, openPrintDialog, refreshPrintSheet } from './print.js';
import { initInstallHint, registerServiceWorker } from './pwa.js';
import { initQuickEntry } from './quick-entry.js';
import { openSearch } from './search.js';
import { openSettings } from './settings.js';
import { initSwipe } from './swipe.js';
import { createSync } from './sync.js';
import { syncProblem } from './sync-rules.js';
import { callServer } from './sync-server.js';
import { exportData, importData } from './transfer.js';
import { $, replaceContent } from './ui.js';
import { renderDay } from './views/day.js';
import { renderExams } from './views/exams.js';
import { renderMonth } from './views/month.js';
import { renderNotices } from './views/notices.js';
import { renderPath } from './views/path.js';
import { renderWeek, weekSidebar } from './views/week.js';

const RENDERERS = Object.freeze({ path: renderPath, day: renderDay, week: renderWeek, month: renderMonth });
const MINUTE_MS = 60 * 1000;
const CHANNEL_NAME = 'abi-planer';
const BACKUP_FLAG = 'lastBackup';
const SNOOZE_FLAG = 'backupSnoozedUntil';
const SNOOZE_MS = 7 * 24 * 60 * MINUTE_MS;
const FALLBACK_NOTE = 'Der normale Speicher ist gerade nicht erreichbar. Neue Einträge liegen im Ersatzspeicher und werden beim nächsten Start übernommen.';

const startTime = new Date();

let state = Object.freeze({
  settings: null,
  entries: [],
  view: 'path',
  cursor: toISODate(startTime),
  today: toISODate(startTime),
  now: startTime.getTime(),
  showPastExams: false,
  showPastDays: false,
  syncText: null,
});
let planner = null;
let sync = null;
let actions = null;
let quickEntry = null;
let updatePathScroll = null;

// ---------- Zustand ----------

function setState(changes) {
  state = Object.freeze({ ...state, ...changes });
  render();
}

/** Ansicht oder Zeitraum wechseln und am Anfang der neuen Ansicht stehen. Der Weg beginnt immer heute. */
function navigate(wanted) {
  const changes = (wanted.view ?? state.view) === 'path' ? { ...wanted, cursor: state.today } : wanted;
  const moved = Object.keys(changes).some((key) => changes[key] !== state[key]);
  setState({ showPastDays: false, ...changes });
  if (!moved) return;
  announcePeriod(state);
  scrollToViewStart();
  if (state.view === 'day') scrollToTimelineFocus();
  if (state.view === 'week') centerToday();
  if (state.view === 'path') scrollToCurrentStation('instant');
}

/** Ansicht wählen; noch ein Tipp auf "Weg" führt zurück zur aktuellen Station. */
function showView(view) {
  if (view === 'path' && state.view === 'path') scrollToCurrentStation();
  else navigate({ view });
}

const step = (direction) => navigate({ cursor: stepCursor(state.view, state.cursor, direction, state.today) });

function goToday() {
  navigate({ cursor: state.today });
  if (state.view === 'path') scrollToCurrentStation();
  else highlight({ dates: [state.today] });
}

/** Neue Daten aus dem Speicher: eigene Änderungen und die aus anderen Fenstern. */
function receiveData({ entries, settings }) {
  const subjectsChanged = JSON.stringify(settings.subjects) !== JSON.stringify(state.settings?.subjects);
  setState({ entries, settings });
  if (subjectsChanged) quickEntry.refresh();
}

const backupText = () => backupReminder({
  entries: state.entries, lastBackup: Number(readFlag(BACKUP_FLAG)), snoozedUntil: Number(readFlag(SNOOZE_FLAG)), now: state.now,
});

/** Alles, was eine Ansicht oder ein Druckblatt braucht; `entries` nur aus dem sichtbaren Zeitraum. */
function contextFor(view, now = new Date(state.now)) {
  const { from, to } = rangeFor(view, state.cursor);
  return {
    ...state,
    now,
    nowMinutes: now.getHours() * 60 + now.getMinutes(),
    entries: state.entries.filter((entry) => entry.date >= from && entry.date <= to),
    allEntries: state.entries,
    exams: state.entries.filter((entry) => entry.kind === 'klausur'),
    actions,
    onTogglePastExams: () => setState({ showPastExams: !state.showPastExams }),
    onTogglePastDays: () => setState({ showPastDays: !state.showPastDays }),
  };
}

// ---------- Zeichnen ----------

function render() {
  document.documentElement.dataset.view = state.view; // der Weg hat einen eigenen Kopf (path.css)
  renderDate(state);
  renderToolbar(state, { onView: showView, onStep: step, onToday: goToday });
  renderTabbar(state, { onView: showView });
  if (!actions || !state.settings) return;
  const context = contextFor(state.view);
  renderCountdown(context, { onSetAbiDate: () => showSettings({ focus: 'abiDate' }) });
  replaceContent($('#exams'), renderExams(context));
  replaceContent($('#side-extra'), ...(state.view === 'week' ? [weekSidebar(context.entries, state.settings)] : []));
  replaceContent($('#notices'), ...renderNotices({ ...context, backupText: backupText(), onExport: exportEntries, onSnoozeBackup: snoozeBackup, onOpenSync: () => showSettings({ focus: 'sync' }) }));
  replaceContent($('#view'), RENDERERS[state.view](context));
  updatePathScroll();
  refreshPrintSheet();
}

// ---------- Sicherung ----------

function setBackupFlag(name, time) {
  writeFlag(name, time);
  setState({});
}

const snoozeBackup = () => setBackupFlag(SNOOZE_FLAG, Date.now() + SNOOZE_MS);

function exportEntries() {
  const notify = (text) => {
    setBackupFlag(BACKUP_FLAG, Date.now());
    showToast(text);
  };
  return exportData({ entries: state.entries, settings: state.settings, today: state.today, notify });
}

// ---------- Fenster aus der Kopfleiste ----------

/** Läuft der Abgleich, erst das Neueste holen: Was danach hier fehlt, wurde gelöscht oder gab es noch nie. */
async function importFile(file) {
  const isSynced = Boolean(await sync?.getCode());
  if (isSynced) {
    const wait = { label: 'Einen Moment …', primary: true, disabled: true };
    openDialog({ title: 'Daten importieren', body: 'Zuerst wird das Neueste von deinen anderen Geräten geholt.', actions: [wait] }); // das Ergebnis ersetzt es
    await sync.now().catch(() => undefined); // ohne Netz zählt der Stand von hier
  }
  await importData({ entries: state.entries, settings: state.settings, file, planner, isSynced });
}

function showSettings({ focus = null } = {}) {
  if (!state.settings) return;
  openSettings({
    getSettings: () => state.settings,
    sync,
    onSave: planner.saveSettings,
    onExport: exportEntries,
    onImport: importFile,
    focus,
  });
}

/** Den Weg gibt es nicht auf Papier, dafür steht dort der Tag. */
const printKind = () => (state.view === 'path' ? 'day' : state.view);

function showPrint() {
  if (!state.settings) return;
  openPrintDialog({ cursor: state.cursor, current: printKind(), contextFor: (view) => contextFor(view, new Date()) });
}

function showSearch() {
  if (!actions || !state.settings) return;
  openSearch({ entries: state.entries, settings: state.settings, today: state.today, onPick: actions.showEntry });
}

// ---------- Uhr ----------

/** Neue Uhrzeit übernehmen; stand die Ansicht auf heute, wandert sie über Mitternacht mit. */
function refreshClock() {
  const now = new Date();
  const today = toISODate(now);
  const isNewDay = today !== state.today;
  setState({ now: now.getTime(), today, cursor: state.cursor === state.today ? today : state.cursor });
  if (isNewDay && state.view === 'path') scrollToCurrentStation('instant'); // der alte Tag ist weg, alles rückt nach oben
}

/** Zum Wechsel der Minute neu zeichnen, solange die App zu sehen ist. */
function startClock() {
  setTimeout(() => {
    if (document.visibilityState === 'visible') refreshClock();
    startClock();
  }, MINUTE_MS - (Date.now() % MINUTE_MS));
}

// ---------- Start ----------

const isTyping = (target) => target.matches('input:not([type=checkbox]), textarea, select') || $('#dialog').open;

function onShortcut(event) {
  if (!actions || isTyping(event.target) || event.altKey) return;
  const isCommand = event.metaKey || event.ctrlKey;
  if (isCommand && event.key === 'z' && !event.shiftKey) {
    event.preventDefault();
    actions.undo();
  }
  if (isCommand) return;
  const shortcuts = {
    ArrowLeft: () => step(-1), ArrowRight: () => step(1), t: goToday,
    e: quickEntry.focus, n: () => actions.newEntry(), s: showSearch, '/': showSearch,
  };
  if (!Object.hasOwn(shortcuts, event.key)) return;
  event.preventDefault();
  shortcuts[event.key]();
}

function bindEvents() {
  $('#add-entry').addEventListener('click', () => actions?.newEntry());
  $('#open-search').addEventListener('click', showSearch);
  $('#open-settings').addEventListener('click', () => showSettings());
  $('#open-print').addEventListener('click', showPrint);
  document.addEventListener('keydown', onShortcut);
  initSwipe($('#view'), step);
  window.matchMedia('(orientation: landscape)').addEventListener('change', centerToday); // gedreht: Spalten statt Liste
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshClock();
    planner?.reload().catch(reportError);
  });
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason));
  window.addEventListener('error', (event) => { if (event.error) reportError(event.error); });
}

const reportError = (error) => showToast(`Da ist etwas schiefgegangen: ${error?.message ?? error}`);

/** Neue Version liegt bereit: Hinweis zeigen, ein Tipp schaltet um und lädt neu. */
function offerUpdate(apply) {
  const button = $('#update-apply');
  button.onclick = () => {
    button.disabled = true;
    apply();
  };
  $('#update-bar').hidden = false;
}

/** Abgleich mit den anderen Geräten. Neu gezeichnet wird nur, wenn ein Hinweis kommt oder geht. */
function startSync(store) {
  sync = createSync({ store, planner, call: callServer });
  sync.subscribe((status) => {
    if (status.state === 'busy') return;
    const syncText = syncProblem(status, Date.now());
    if (syncText !== state.syncText) setState({ syncText });
  });
  sync.start();
}

async function loadData() {
  try {
    const store = await openStore();
    const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(CHANNEL_NAME) : null;
    planner = await createPlanner({ store, channel, onChange: receiveData, onError: reportError, onLocalChange: () => sync?.soon() });
    actions = createActions({ planner, getState: () => state, setState, navigate });
    render();
    scrollToCurrentStation('instant');
    if (store.kind === 'IndexedDB') startSync(store); // der Ersatzspeicher kann sich nichts zum Hochladen merken
    navigator.storage?.persist?.().catch(() => undefined); // Bitte, die Daten nie von selbst zu löschen; ein Nein ändert nichts
    if (store.fallbackReason) showMessage('Speicher eingeschränkt', `${FALLBACK_NOTE} (${store.fallbackReason})`);
  } catch (error) {
    showMessage('Speicher nicht verfügbar', `Deine Daten können gerade nicht geladen werden. (${error.message})`);
  }
}

history.scrollRestoration = 'manual'; // nach dem Neuladen steht der Weg bei der aktuellen Station, nicht an der alten Stelle
initDialogHost();
quickEntry = initQuickEntry({ root: $('#quick'), getSettings: () => state.settings, saveEntries: (...args) => actions.add(...args) });
bindEvents();
updatePathScroll = initPathScroll();
initPrinting(() => (state.settings ? { kind: printKind(), context: contextFor(printKind(), new Date()) } : null));
initInstallHint($('#install-hint'));
registerServiceWorker({ onUpdate: offerUpdate, onError: showToast });
render();
startClock();
loadData();
