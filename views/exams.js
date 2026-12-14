// Bereich "Prüfungen": kommende Klausuren als Karten mit Fachfarbe und Live-Countdown.
// Seitenleiste auf großen Bildschirmen, auf dem iPhone ganz oben als waagrechte Leiste.

import { examCountdown, isUrgentExam, splitExams } from '../calendar.js';
import { el, formatDayMonth, formatWeekdayShort, icon, subjectOf } from '../ui.js';

function examCard(entry, { settings, today, now, isPast, actions }) {
  const subject = subjectOf(settings, entry.subject);
  const urgent = !isPast && isUrgentExam(entry, today);
  const classes = ['exam-card', urgent && 'is-urgent', isPast && 'is-past'].filter(Boolean).join(' ');
  const when = [`${formatWeekdayShort(entry.date)} ${formatDayMonth(entry.date)}`, entry.time].filter(Boolean).join(' · ');
  return el('li', {}, [
    el('button', {
      className: classes,
      style: { '--subject': subject.color },
      attrs: { type: 'button', 'aria-label': `${entry.title}, ${subject.name}, ${when}, ${isPast ? 'vorbei' : `noch ${examCountdown(entry, now)}`}` },
      on: { click: () => actions.openEntry(entry) },
    }, [
      el('span', { className: 'exam-when', text: when }),
      el('span', { className: 'exam-title', text: entry.title }),
      el('span', { className: 'exam-subject', text: subject.name }),
      el('span', { className: 'exam-countdown' }, [
        urgent ? icon('flag', 'icon icon-sm') : null,
        isPast ? 'vorbei' : examCountdown(entry, now),
      ]),
    ]),
  ]);
}

function emptyNote(hasPast, actions) {
  return el('div', { className: 'exams-empty' }, [
    el('p', { className: 'muted', text: hasPast ? 'Keine kommenden Prüfungen.' : 'Noch keine Prüfungen eingetragen.' }),
    el('button', {
      className: 'btn', attrs: { type: 'button' },
      on: { click: () => actions.newEntry({ kind: 'klausur' }) },
    }, [icon('plus', 'icon icon-sm'), 'Prüfung eintragen']),
  ]);
}

/**
 * @param {{ exams: object[], settings: object, today: string, now: Date, showPast: boolean, actions: object }} context
 */
export function renderExams({ exams, settings, today, now, showPast, actions }) {
  const { upcoming, past } = splitExams(exams, now);
  const cardContext = { settings, today, now, actions };
  const pastToggle = past.length
    ? el('button', {
      className: 'btn btn-quiet exams-toggle',
      attrs: { type: 'button', 'aria-expanded': showPast },
      text: showPast ? 'Vergangene ausblenden' : `Vergangene anzeigen (${past.length})`,
      on: { click: actions.togglePastExams },
    })
    : null;
  return el('section', { className: 'exams', attrs: { 'aria-labelledby': 'exams-title' } }, [
    el('header', { className: 'exams-head' }, [el('h2', { attrs: { id: 'exams-title' }, text: 'Prüfungen' }), pastToggle]),
    upcoming.length
      ? el('ul', { className: 'exam-list', dataset: { keepScroll: 'exams' } }, upcoming.map((entry) => examCard(entry, { ...cardContext, isPast: false })))
      : emptyNote(past.length > 0, actions),
    showPast && past.length
      ? el('ul', { className: 'exam-list is-past-list', dataset: { keepScroll: 'exams-past' }, attrs: { 'aria-label': 'Vergangene Prüfungen' } },
        past.map((entry) => examCard(entry, { ...cardContext, isPast: true })))
      : null,
  ]);
}
