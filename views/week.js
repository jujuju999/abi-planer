// Wochenansicht: 7 Spalten mit Kalenderwoche im Kopf, Abhaken, "+" pro Tag,
// Seitenleiste mit Lernblöcken pro Fach und erledigt x/y.

import { groupByDate, hasExam, isUrgentExam, isoWeek, sortByTime, weekDays, weekStats } from '../calendar.js';
import {
  countLabel, el, emptyState, entryRow, formatDayLong, formatDayMonth, formatDuration, formatWeekdayShort, icon,
} from '../ui.js';

export const WEEK_EXAMPLES = Object.freeze([
  'Am Donnerstag 2 Stunden Chemie Energetik lernen',
  'Freitag Informatik Kursarbeit',
  'Samstag von 14 bis 18 Uhr Schicht',
]);

function dayColumn(iso, { today, now, byDate, settings, actions }) {
  const list = sortByTime(byDate[iso] ?? []);
  const classes = [
    'week-day',
    iso < today && 'is-past',
    iso === today && 'is-today',
    hasExam(list) && 'has-exam',
    list.some((e) => isUrgentExam(e, today)) && 'is-urgent',
  ];
  return el('section', { className: classes.filter(Boolean).join(' '), attrs: { 'aria-label': formatDayLong(iso) }, dataset: { date: iso, key: iso } }, [
    el('button', {
      className: 'week-day-head', attrs: { type: 'button' },
      on: { click: () => actions.openDay(iso) },
    }, [
      el('span', { className: 'week-day-name', text: formatWeekdayShort(iso) }),
      el('span', { className: 'week-day-date', text: formatDayMonth(iso) }),
      hasExam(list) ? el('span', { className: 'exam-mark', attrs: { title: 'Klausur' } }, [icon('exam', 'icon icon-sm')]) : null,
    ]),
    el('ul', { className: 'entry-list' }, list.map((entry) => entryRow(entry, {
      settings, today, now, onOpen: actions.openEntry, onToggle: actions.toggleDone,
    }))),
    el('button', {
      className: 'add-day', attrs: { type: 'button', 'aria-label': `Eintrag am ${formatDayLong(iso)} hinzufügen` },
      on: { click: () => actions.newEntry({ date: iso }) },
    }, [icon('plus')]),
  ]);
}

/**
 * iPhone: In der laufenden Woche sind die vergangenen Tage eingeklappt, damit heute oben steht.
 * Auf breiteren Bildschirmen ausgeblendet, dort stehen alle Tage nebeneinander (phone.css).
 */
function pastDaysToggle(days, { today, byDate, showPastDays, onTogglePastDays }) {
  const past = days.filter((iso) => iso < today);
  if (past.length === 0 || !days.includes(today)) return null;
  const count = past.reduce((sum, iso) => sum + (byDate[iso] ?? []).length, 0);
  const range = past.length === 1 ? formatWeekdayShort(past[0]) : `${formatWeekdayShort(past[0])}–${formatWeekdayShort(past.at(-1))}`;
  return el('button', {
    className: 'past-days', attrs: { type: 'button', 'aria-expanded': showPastDays }, on: { click: onTogglePastDays },
  }, [icon(showPastDays ? 'chevron-up' : 'chevron-down', 'icon icon-sm'), `${range} ${showPastDays ? 'ausblenden' : 'anzeigen'}`,
    el('span', { className: 'muted', text: count === 0 ? 'nichts eingetragen' : countLabel(count) })]);
}

function subjectBar(subject, maxBlocks) {
  return el('li', { className: 'stat-row', style: { '--subject': subject.color, '--share': String(subject.blocks / maxBlocks) } }, [
    el('span', { className: 'stat-name', text: subject.name }),
    el('span', { className: 'stat-value', text: `${subject.done}/${subject.blocks}${subject.minutes ? ` · ${formatDuration(subject.minutes)}` : ''}` }),
    el('span', { className: 'stat-bar', attrs: { 'aria-hidden': 'true' } }),
  ]);
}

/** Lernblöcke pro Fach und erledigt x/y. Auf großen Bildschirmen zeigt app.js sie in der App-Seitenleiste. */
export function weekSidebar(entries, settings) {
  const stats = weekStats(entries, settings.subjects);
  const maxBlocks = Math.max(1, ...stats.subjects.map((s) => s.blocks));
  const share = stats.total ? stats.done / stats.total : 0;
  return el('aside', { className: 'week-side' }, [
    el('h3', { text: 'Lernblöcke' }),
    stats.subjects.length
      ? el('ul', { className: 'stat-list' }, stats.subjects.map((s) => subjectBar(s, maxBlocks)))
      : el('p', { className: 'muted', text: 'Noch keine Lernblöcke in dieser Woche.' }),
    el('h3', { text: 'Erledigt' }),
    el('p', { className: 'done-count' }, [el('strong', { text: `${stats.done}/${stats.total}` })]),
    el('span', { className: 'progress', style: { '--share': String(share) }, attrs: { role: 'presentation' } }),
  ]);
}

export function renderWeek(context) {
  const { cursor, entries, settings, showPastDays, actions } = context;
  const days = weekDays(cursor);
  const byDate = groupByDate(entries);
  const pastDays = pastDaysToggle(days, { ...context, byDate });
  return el('div', { className: pastDays && !showPastDays ? 'week is-collapsed' : 'week' }, [
    el('header', { className: 'view-head' }, [
      el('h2', { text: `Kalenderwoche ${isoWeek(cursor)}` }),
    ]),
    entries.length === 0
      ? emptyState('Diese Woche ist noch leer.', WEEK_EXAMPLES, actions.pickExample)
      : null,
    pastDays,
    el('div', { className: 'week-layout' }, [
      el('div', { className: 'week-columns', dataset: { keepScroll: `week-${days[0]}` } }, days.map((iso) => dayColumn(iso, { ...context, byDate }))),
      weekSidebar(entries, settings),
    ]),
  ]);
}
