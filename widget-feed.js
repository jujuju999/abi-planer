// Widget auf dem iPhone: welche Einträge es zu sehen bekommt. Reine Funktionen.
// Die Liste liegt lesbar in der Datenbank (sync.js, supabase/schema.sql), darum nur Titel und Zeiten der nächsten Tage.

import { sortByTime } from './calendar.js';
import { addDays } from './dates.js';

const DAYS = 14;
const MAX_ENTRIES = 200; // auch die Grenze der Datenbank
const MAX_TITLE = 80;

const shorten = (title) => [...title].slice(0, MAX_TITLE).join('');

/** Offene Einträge von heute bis in zwei Wochen, nach Tag und Uhrzeit, ohne Uhrzeit am Ende des Tages. */
export function widgetEntries(entries, today) {
  const last = addDays(today, DAYS);
  return sortByTime(entries.filter((entry) => !entry.done && entry.date >= today && entry.date <= last))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_ENTRIES)
    .map(({ date, time, dur, title }) => ({ date, time, dur, title: shorten(title) }));
}
