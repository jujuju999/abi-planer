// Bereich "Prüfungen": kommende Klausuren als Karten mit Fachfarbe und Live-Countdown.
// Seitenleiste auf großen Bildschirmen, auf dem iPhone ganz oben als waagrechte Leiste.

import { examCountdown, isUrgentExam, splitExams } from '../calendar.js';
import { studyProgress } from '../planning.js';
import { el, formatDayShort, icon, longShort, subjectOf } from '../ui.js';

/** "Chemie · 2/6 Lernblöcke"; ohne geplante Blöcke nur das Fach. */
function subjectLine(entry, subject, allEntries) {
  const { done, total } = studyProgress(entry, allEntries);
  return total > 0 ? `${subject.name} · ${done}/${total} Lernblöcke` : subject.name;
}

function examCard(entry, { settings, today, now, isPast, allEntries, actions }) {
  const subject = subjectOf(settings, entry.subject);
  const urgent = !isPast && isUrgentExam(entry, today);
  const classes = ['exam-card', urgent && 'is-urgent', isPast && 'is-past'].filter(Boolean).join(' ');
  const day = formatDayShort(entry.date);
  const time = entry.time ? ` · ${entry.time}` : '';
  return el('li', { dataset: { key: entry.id } }, [
    el('button', {
      className: classes,
      style: { '--subject': subject.color },
      attrs: { type: 'button', 'aria-label': `${entry.title}, ${subject.name}, ${day}${time}, ${isPast ? 'vorbei' : `noch ${examCountdown(entry, now)}`}` },
      on: { click: () => actions.openEntry(entry) },
    }, [
      el('span', { className: 'exam-when' }, [day, el('span', { className: 'exam-time', text: time })]),
      el('span', { className: 'exam-title', text: entry.title }),
      el('span', { className: 'exam-subject', text: isPast ? subject.name : subjectLine(entry, subject, allEntries) }),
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
 * @param {{ exams: object[], allEntries: object[], settings: object, today: string, now: Date, showPastExams: boolean, actions: object, onTogglePastExams: () => void }} context
 */
export function renderExams({ exams, allEntries, settings, today, now, showPastExams: showPast, actions, onTogglePastExams }) {
  const { upcoming, past } = splitExams(exams, now);
  const cardContext = { settings, today, now, allEntries, actions };
  const pastToggle = past.length
    ? el('button', {
      className: 'btn btn-quiet exams-toggle',
      attrs: { type: 'button', 'aria-expanded': showPast },
      on: { click: onTogglePastExams },
    }, showPast ? longShort('Vergangene ausblenden', 'aus\u00ADblenden') : longShort(`Vergangene anzeigen (${past.length})`, `${past.length} vorbei`))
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
