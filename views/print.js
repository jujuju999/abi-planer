// Druckblätter für Monat, Woche und Tag: je genau eine A4-Seite, schwarz-weiß lesbar,
// Fachfarbe nur als kleiner Balken. Gestaltung in print.css (nur im Druck geladen).

import {
  daysUntilLabel, groupByDate, layoutTimeline, limitList, monthGrid, rangeFor, sortByTime, splitExams,
  weekDays, weeksLabel,
} from '../calendar.js';
import { daysBetween, formatDateLong } from '../parser.js';
import {
  KIND_LABELS, el, formatDayMonth, formatDuration, formatMonthYear, formatTimeRange,
  formatWeekRange, formatWeekdayShort, icon, subjectOf,
} from '../ui.js';

/** Monat und Woche quer, Tag hoch. */
export const PRINT_ORIENTATION = Object.freeze({ month: 'landscape', week: 'landscape', day: 'portrait' });

// Platz pro Monatszelle bzw. Wochentag. Muss zu den mm-Werten in print.css passen.
const MONTH_LINES = Object.freeze({ 4: 8, 5: 6, 6: 5 });
const WEEK_ENTRY_SLOTS = 9;
const DAY_TASK_SLOTS = 12;
const DAY_EMPTY_TASKS = 5;
const NEXT_EXAMS = 3;
const WEEKDAY_NAMES = Object.freeze(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);

// ---------- Bausteine ----------

function abiLine(settings, today) {
  if (!settings.abiDate) return null;
  const days = daysBetween(today, settings.abiDate);
  if (days < 0) return null;
  const text = days === 0 ? 'Heute ist Abi' : `noch ${days} ${days === 1 ? 'Tag' : 'Tage'} bis zum Abi`;
  return el('p', { className: 'p-abi', text });
}

function sheetHeader(title, weeks, settings, today) {
  return el('header', { className: 'p-head' }, [
    el('div', {}, [el('h1', { text: title }), el('p', { className: 'p-sub', text: weeks })]),
    abiLine(settings, today),
  ]);
}

const checkBox = (entry) => el('span', { className: entry?.done ? 'p-box is-done' : 'p-box' }, [entry?.done ? icon('check', 'p-icon') : null]);
const subjectBar = (color) => el('span', { className: 'p-bar', style: { '--subject': color } });

function marks(entry) {
  return [
    entry.prio ? icon('flag', 'p-icon') : null,
    entry.kind === 'belohnung' ? icon('star', 'p-icon') : null,
  ];
}

/** Eine Zeile: [Kästchen] Balken Uhrzeit Titel (Klausur fett) + Meta. */
function entryLine(entry, settings, { box = false, meta = false } = {}) {
  const subject = subjectOf(settings, entry.subject);
  const classes = ['p-entry', entry.kind === 'klausur' && 'is-exam', entry.done && 'is-done'].filter(Boolean).join(' ');
  const metaText = [formatTimeRange(entry), subject.name, !entry.time && formatDuration(entry.dur), entry.kind === 'klausur' && KIND_LABELS.klausur]
    .filter(Boolean).join(' · ');
  return el('li', { className: classes }, [
    box ? checkBox(entry) : null,
    subjectBar(subject.color),
    el('span', { className: 'p-entry-text' }, [
      el('span', { className: 'p-entry-title' }, [!meta && entry.time ? el('span', { className: 'p-time', text: entry.time }) : null, entry.title, ...marks(entry)]),
      meta ? el('span', { className: 'p-meta', text: metaText }) : null,
    ]),
  ]);
}

const moreLine = (hidden) => (hidden > 0 ? el('li', { className: 'p-more', text: `+${hidden} weitere` }) : null);
// Mehr Linien als je passen; der Rest wird vom Blatt abgeschnitten (overflow: hidden).
const NOTE_LINES = 40;
const notesArea = (className = '') => el('div', { className: ['p-lines', className].filter(Boolean).join(' '), attrs: { 'aria-hidden': 'true' } },
  Array.from({ length: NOTE_LINES }, () => el('span', { className: 'p-rule' })));

// ---------- Monat ----------

function monthCell(iso, { month, byDate, settings, maxLines }) {
  const list = sortByTime(byDate[iso] ?? []);
  const { shown, hidden } = limitList(list, maxLines);
  const hasExam = list.some((e) => e.kind === 'klausur');
  return el('div', { className: iso.slice(0, 7) === month ? 'p-cell' : 'p-cell is-outside' }, [
    el('span', { className: 'p-daynum' }, [String(Number(iso.slice(8))), hasExam ? icon('exam', 'p-icon') : null]),
    el('ul', { className: 'p-list' }, [...shown.map((entry) => entryLine(entry, settings)), moreLine(hidden)]),
  ]);
}

export function printMonth({ cursor, today, entries, settings }) {
  const grid = monthGrid(cursor);
  const { from, to } = rangeFor('month', cursor);
  const byDate = groupByDate(entries);
  const context = { month: cursor.slice(0, 7), byDate, settings, maxLines: MONTH_LINES[grid.length] ?? MONTH_LINES[6] };
  return el('section', { className: 'print-sheet p-landscape p-month' }, [
    sheetHeader(formatMonthYear(cursor), weeksLabel(from, to), settings, today),
    el('div', { className: 'p-month-grid', style: { '--rows': String(grid.length) } }, [
      ...WEEKDAY_NAMES.map((name) => el('span', { className: 'p-weekday', text: name })),
      ...grid.flat().map((iso) => monthCell(iso, context)),
    ]),
  ]);
}

// ---------- Woche ----------

function weekDay(iso, { byDate, settings }) {
  const { shown, hidden } = limitList(sortByTime(byDate[iso] ?? []), WEEK_ENTRY_SLOTS);
  return el('div', { className: 'p-day' }, [
    el('h2', { className: 'p-day-head' }, [el('strong', { text: formatWeekdayShort(iso) }), ` ${formatDayMonth(iso)}`]),
    el('ul', { className: 'p-list' }, [...shown.map((entry) => entryLine(entry, settings, { box: true, meta: true })), moreLine(hidden)]),
    notesArea(),
  ]);
}

function nextExams(exams, { today, now, settings }) {
  const upcoming = splitExams(exams, now).upcoming.slice(0, NEXT_EXAMS);
  return el('footer', { className: 'p-exams' }, [
    el('h2', { text: 'Nächste Prüfungen' }),
    upcoming.length
      ? el('ol', {}, upcoming.map((entry) => el('li', {}, [
        subjectBar(subjectOf(settings, entry.subject).color),
        el('span', { className: 'p-exam-date', text: `${formatWeekdayShort(entry.date)} ${formatDayMonth(entry.date)}` }),
        el('span', { className: 'p-exam-title', text: entry.title }),
        el('strong', { className: 'p-exam-days', text: daysUntilLabel(today, entry.date) }),
      ])))
      : el('p', { className: 'p-meta', text: 'Keine Prüfungen eingetragen.' }),
  ]);
}

export function printWeek({ cursor, today, now, entries, exams, settings }) {
  const days = weekDays(cursor);
  const byDate = groupByDate(entries);
  return el('section', { className: 'print-sheet p-landscape p-week' }, [
    sheetHeader(`Woche ${formatWeekRange(days[0], days[6])}`, weeksLabel(days[0], days[6]), settings, today),
    el('div', { className: 'p-week-grid' }, days.map((iso) => weekDay(iso, { byDate, settings }))),
    nextExams(exams, { today, now, settings }),
  ]);
}

// ---------- Tag ----------

const pad2 = (n) => String(n).padStart(2, '0');

function timelineBlock(block, { origin, total, settings }) {
  const { entry } = block;
  const subject = subjectOf(settings, entry.subject);
  const percent = (minutes) => `${(minutes / total) * 100}%`;
  return el('div', {
    className: entry.kind === 'klausur' ? 'p-block is-exam' : 'p-block',
    style: {
      top: percent(block.start - origin), height: percent(block.end - block.start),
      left: `${(block.column / block.columns) * 100}%`, width: `calc(${100 / block.columns}% - 1mm)`,
    },
  }, [
    checkBox(entry),
    subjectBar(subject.color),
    el('span', { className: 'p-entry-text' }, [
      el('span', { className: 'p-entry-title' }, [entry.title, ...marks(entry)]),
      el('span', { className: 'p-meta', text: `${formatTimeRange(entry)} · ${subject.name}` }),
    ]),
  ]);
}

function dayTimeline(dayEntries, settings) {
  const blocks = layoutTimeline(dayEntries.filter((e) => e.time));
  const startHour = Math.min(settings.dayStart, ...blocks.map((b) => Math.floor(b.start / 60)));
  const endHour = Math.min(24, Math.max(settings.dayEnd, ...blocks.map((b) => Math.ceil(b.end / 60))));
  const origin = startHour * 60;
  const total = (endHour - startHour) * 60;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  return el('div', { className: 'p-timeline', style: { '--hours': String(hours.length) } }, [
    ...hours.map((hour) => el('div', { className: 'p-hour' }, [el('span', { text: `${pad2(hour)}:00` })])),
    el('div', { className: 'p-blocks' }, blocks.map((block) => timelineBlock(block, { origin, total, settings }))),
  ]);
}

function daySide(dayEntries, settings) {
  const tasks = sortByTime(dayEntries.filter((e) => !e.time && e.kind !== 'belohnung'));
  const { shown, hidden } = limitList(tasks, DAY_TASK_SLOTS);
  const empty = Math.max(0, DAY_EMPTY_TASKS - shown.length);
  const rewards = dayEntries.filter((e) => e.kind === 'belohnung').map((e) => e.title).join(', ');
  return el('div', { className: 'p-side' }, [
    el('h2', { text: 'Aufgaben' }),
    el('ul', { className: 'p-list p-tasks' }, [
      ...shown.map((entry) => entryLine(entry, settings, { box: true, meta: true })),
      moreLine(hidden),
      ...Array.from({ length: empty }, () => el('li', { className: 'p-entry p-blank' }, [checkBox(null), el('span', { className: 'p-write' })])),
    ]),
    el('h2', { text: 'Notizen' }),
    notesArea('p-notes'),
    el('p', { className: 'p-reward' }, [
      icon('star', 'p-icon'),
      'Belohnung heute: ',
      rewards ? el('strong', { text: rewards }) : el('span', { className: 'p-write' }),
    ]),
  ]);
}

export function printDay({ cursor, today, entries, settings }) {
  const dayEntries = entries.filter((e) => e.date === cursor);
  return el('section', { className: 'print-sheet p-portrait p-day-sheet' }, [
    sheetHeader(formatDateLong(cursor), weeksLabel(cursor, cursor), settings, today),
    el('div', { className: 'p-day-body' }, [dayTimeline(dayEntries, settings), daySide(dayEntries, settings)]),
  ]);
}

export const PRINT_BUILDERS = Object.freeze({ month: printMonth, week: printWeek, day: printDay });
