// Monatsansicht: Raster Mo–So, farbige Chips (max. 3, sonst "+n"), Klausurtage hervorgehoben.

import { groupByDate, hasExam, isUrgent, isUrgentExam, monthGrid, sortByTime } from '../calendar.js';
import { el, emptyState, formatDayLong, icon, subjectOf } from '../ui.js';

const MAX_CHIPS = 3;
const WEEKDAY_NAMES = Object.freeze(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);

export const MONTH_EXAMPLES = Object.freeze([
  'in 2 Wochen Englisch Klausur',
  'nächste Woche Mittwoch Deutsch Erörterung üben',
  'am Wochenende chillen',
]);

function chip(entry, { settings, today }) {
  const classes = ['chip', entry.done && 'is-done', entry.kind === 'belohnung' && 'is-reward', isUrgent(entry, today) && 'is-urgent'];
  return el('li', {
    className: classes.filter(Boolean).join(' '),
    style: { '--subject': subjectOf(settings, entry.subject).color },
  }, [entry.kind === 'belohnung' ? icon('star', 'icon icon-xs') : null, el('span', { text: entry.title })]);
}

function dayLabel(iso, list) {
  const count = list.length === 1 ? '1 Eintrag' : `${list.length} Einträge`;
  return `${formatDayLong(iso)}, ${list.length ? count : 'frei'}${hasExam(list) ? ', Klausur' : ''}`;
}

function dayCell(iso, { month, today, byDate, settings, actions }) {
  const list = sortByTime(byDate[iso] ?? []);
  const classes = [
    'month-day',
    iso.slice(0, 7) !== month && 'is-outside',
    iso === today && 'is-today',
    hasExam(list) && 'has-exam',
    list.some((e) => isUrgentExam(e, today)) && 'is-urgent',
  ];
  const more = list.length - MAX_CHIPS;
  return el('button', {
    className: classes.filter(Boolean).join(' '),
    attrs: { type: 'button', 'aria-label': dayLabel(iso, list) },
    dataset: { date: iso },
    on: { click: () => actions.openDay(iso) },
  }, [
    el('span', { className: 'month-day-head' }, [
      el('span', { className: 'day-number', text: String(Number(iso.slice(8))) }),
      hasExam(list) ? icon('exam', 'icon icon-sm exam-mark') : null,
    ]),
    el('ul', { className: 'chips' }, list.slice(0, MAX_CHIPS).map((entry) => chip(entry, { settings, today }))),
    more > 0 ? el('span', { className: 'chip-more', text: `+${more}` }) : null,
  ]);
}

export function renderMonth({ cursor, today, entries, settings, actions }) {
  const month = cursor.slice(0, 7);
  const byDate = groupByDate(entries);
  const inMonth = entries.filter((e) => e.date.startsWith(month));
  return el('div', { className: 'month' }, [
    inMonth.length === 0
      ? emptyState('In diesem Monat ist noch nichts eingetragen.', MONTH_EXAMPLES, actions.pickExample)
      : null,
    el('div', { className: 'month-grid' }, [
      ...WEEKDAY_NAMES.map((name) => el('span', { className: 'month-weekday', attrs: { 'aria-hidden': 'true' }, text: name })),
      ...monthGrid(cursor).flat().map((iso) => dayCell(iso, { month, today, byDate, settings, actions })),
    ]),
  ]);
}
