// Alles, was Einträge ändert: speichern, melden (mit "Rückgängig") und die Stelle in der Ansicht zeigen.
// Jede Aktion bekommt zuerst `app`: { planner, getState, setState, navigate }.

import { rangeFor, referenceDate } from './calendar.js';
import { parseISODate } from './dates.js';
import { FALLBACK_SUBJECT_ID, changedFields, createEntry } from './db.js';
import { openDialog, showMessage } from './dialog.js';
import { openEditor } from './editor.js';
import { hideToast, highlight, showToast } from './feedback.js';
import { repeatLabel } from './forms.js';
import { openLeftovers } from './leftovers.js';
import { parseEntries } from './parser.js';
import { createEntries, followingInSeries, moveToToday, openTasks, seriesEdits, studyProgress } from './planning.js';
import { openStudyPlan } from './study-plan.js';
import {
  KIND_LABELS, countLabel, el, formatDayLong, formatDayShort, formatDuration, repeatSummary, savedSummary, subjectOf,
} from './ui.js';

const BLANK_ENTRY = Object.freeze({
  title: '', subject: FALLBACK_SUBJECT_ID, kind: 'aufgabe', time: '', dur: 0, prio: false, done: false, note: '', repeat: '', until: '',
});

const minutesNow = () => new Date().getHours() * 60 + new Date().getMinutes();

// ---------- Ändern und melden ----------

/** Führt eine Änderung aus; geht sie schief, steht der Grund in einem Fenster und die Ansicht zeigt wieder den alten Stand. */
async function attempt({ setState }, title, work) {
  try {
    hideToast();
    await work();
  } catch (error) {
    setState({});
    showMessage(title, error.message);
  }
}

const undo = (app) => attempt(app, 'Nicht zurückgenommen', async () => {
  if (await app.planner.undo()) showToast('Rückgängig gemacht');
});

const notify = (app, text) => showToast(text, { label: 'Rückgängig', run: () => undo(app) });

/** Zum ersten Tag springen, falls keiner der Einträge zu sehen ist (der Weg bleibt bei heute), dann melden und aufblinken lassen. */
function present(app, entries, text) {
  const { view, cursor, today } = app.getState();
  const dates = [...new Set(entries.map((entry) => entry.date))].sort();
  const { from, to } = rangeFor(view, cursor);
  if (view !== 'path' && !dates.some((date) => date >= from && date <= to)) app.navigate({ cursor: dates[0] });
  if (dates[0] < today) app.setState({ showPastDays: true });
  notify(app, text);
  highlight(view === 'day' || view === 'path' ? { ids: entries.map((entry) => entry.id) } : { dates });
}

/**
 * Neue Einträge in einem Schritt speichern.
 * @param {object[]} entries @param {() => void} [onSaved] läuft, bevor die Stelle gezeigt wird (Schnelleingabe: Vorschau leeren)
 */
async function add(app, entries, onSaved) {
  await app.planner.commit({ put: entries });
  onSaved?.();
  present(app, entries, savedSummary(entries));
}

/** Mehrere Einträge in einem Schritt ändern. @returns {Promise<object[]>} die Einträge mit ihren neuen Feldern */
async function saveEdits(app, edits) {
  await app.planner.updateAll(edits);
  return edits.map(({ entry, changes }) => ({ ...entry, ...changes }));
}

/** @param {object[]} following Einträge derselben Wiederholung, für die die Änderung auch gelten soll */
async function change(app, entry, values, following) {
  const changes = changedFields(entry, values);
  if (Object.keys(changes).length === 0) return;
  const [changed, ...others] = await saveEdits(app, seriesEdits(entry, changes, following));
  const single = changes.date ? `Verschoben – ${formatDayShort(changes.date)}` : 'Gespeichert';
  present(app, [changed], others.length > 0 ? `${countLabel(others.length + 1)} geändert` : single);
}

async function remove(app, entries) {
  await app.planner.commit({ remove: entries.map((entry) => entry.id) });
  notify(app, entries.length > 1 ? `${countLabel(entries.length)} gelöscht` : `„${entries[0].title}“ gelöscht`);
}

const toggleDone = (app, entry, done) => attempt(app, 'Nicht gespeichert', () => app.planner.update(entry, { done }));

// ---------- Fenster ----------

/** Zeile im Fenster einer Prüfung: Stand der Lernblöcke und, solange sie bevorsteht, der Weg zum Lernplan. */
function studyBanner(app, entry) {
  const { entries, today } = app.getState();
  const { done, total } = studyProgress(entry, entries);
  const isUpcoming = entry.date > today;
  if (entry.kind !== 'klausur' || (!isUpcoming && total === 0)) return null;
  return {
    text: total > 0 ? `${done}/${total} Lernblöcke erledigt` : 'Lernblöcke bis dahin verteilen?',
    label: isUpcoming ? 'Lernen planen' : '',
    onClick: (values) => planExam(app, { ...entry, ...values }),
  };
}

function openEntry(app, entry) {
  const { entries, settings } = app.getState();
  const following = followingInSeries(entries, entry);
  openEditor({
    draft: entry,
    settings,
    followingCount: following.length,
    banner: studyBanner(app, entry),
    onSave: (values, { series }) => change(app, entry, values, series ? following : []),
    onDelete: ({ series }) => remove(app, series ? [entry, ...following] : [entry]),
  });
}

function newEntry(app, fields = {}) {
  const { cursor, settings } = app.getState();
  openEditor({
    draft: { ...BLANK_ENTRY, date: cursor, ...fields },
    settings,
    onSave: (values) => add(app, createEntries(values, { abiDate: settings.abiDate, now: Date.now() })),
  });
}

/** Lernblöcke für eine Prüfung verteilen; alle bekommen denselben Zeitpunkt und gehören damit zusammen. */
function planExam(app, exam) {
  const { entries, settings, today } = app.getState();
  const now = Date.now();
  const onSave = (blocks) => add(app, blocks.map((fields) => createEntry(fields, now)));
  openStudyPlan({ exam, entries, settings, today, nowMinutes: minutesNow(), onSave });
}

/** Liegengebliebenes auf heute holen; was eine Uhrzeit hatte, bekommt die nächste freie. */
function bringToToday(app, tasks) {
  const { entries, today, settings: { dayStart, dayEnd } } = app.getState();
  const day = entries.filter((entry) => entry.date === today);
  return saveEdits(app, moveToToday(tasks, day, { today, nowMinutes: minutesNow(), dayStart, dayEnd }));
}

function showLeftovers(app) {
  const { entries, today, settings } = app.getState();
  openLeftovers({
    tasks: openTasks(entries, today),
    findEntry: (id) => app.getState().entries.find((entry) => entry.id === id),
    settings,
    today,
    onToggle: (entry, done) => toggleDone(app, entry, done),
    onMove: (tasks) => attempt(app, 'Nicht verschoben', () => bringToToday(app, tasks)),
    onMoveAll: (tasks) => attempt(app, 'Nicht verschoben', async () => {
      const moved = await bringToToday(app, tasks);
      present(app, moved, `${countLabel(moved.length)} auf heute verschoben`);
    }),
  });
}

/** Den Tag eines Eintrags zeigen und den Eintrag aufblinken lassen (Treffer der Suche). */
function showEntry(app, entry) {
  app.navigate({ view: 'day', cursor: entry.date });
  highlight({ ids: [entry.id] });
}

// ---------- Beispielsätze ----------

/** "Dienstag, 15. Dezember · 16:00 · 2 h · Mathe · Lernen · Jede Woche: 10 Einträge, der letzte am Di 16.2." */
function describeFields(fields, settings) {
  const parts = [
    formatDayLong(fields.date), fields.time, formatDuration(fields.dur),
    subjectOf(settings, fields.subject).name, KIND_LABELS[fields.kind], fields.prio ? 'wichtig' : '',
    fields.repeat ? `${repeatLabel(fields.repeat)}: ${repeatSummary(fields, settings.abiDate)}` : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

const examplePreview = (sentence, parsed, settings) => el('div', { className: 'preview' }, [
  el('p', { className: 'preview-sentence', text: `„${sentence}“` }),
  el('ul', { className: 'preview-list' }, parsed.map((fields) => el('li', {}, [
    el('strong', { text: fields.title }), el('span', { className: 'muted', text: describeFields(fields, settings) }),
  ]))),
]);

/** Beispielsatz antippen: Vorschau der erkannten Einträge, dann anlegen. */
function pickExample(app, sentence) {
  const { view, cursor, today, settings } = app.getState();
  const parsed = parseEntries(sentence, parseISODate(referenceDate(view, cursor, today)), { subjects: settings.subjects });
  const create = async ({ close }) => {
    const options = { abiDate: settings.abiDate, now: Date.now() };
    close('saved');
    await attempt(app, 'Nicht gespeichert', () => add(app, parsed.flatMap((fields) => createEntries(fields, options))));
  };
  openDialog({
    title: parsed.length === 1 ? 'Eintrag anlegen?' : `${parsed.length} Einträge anlegen?`,
    body: examplePreview(sentence, parsed, settings),
    actions: [{ label: 'Abbrechen' }, { label: 'Anlegen', primary: true, onClick: create }],
  });
}

/**
 * @param {{ planner: object, getState: () => object, setState: (changes: object) => void, navigate: (changes: object) => void }} app
 * setState zeichnet nur neu, navigate wechselt Ansicht oder Zeitraum.
 */
export function createActions(app) {
  const openDay = (_, iso) => app.navigate({ view: 'day', cursor: iso });
  const all = { add, newEntry, openDay, openEntry, pickExample, showEntry, showLeftovers, toggleDone, undo };
  return Object.freeze(Object.fromEntries(Object.entries(all).map(([name, action]) => [name, (...args) => action(app, ...args)])));
}
