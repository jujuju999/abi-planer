// Schmale Hinweise über der Ansicht: Probleme beim Abgleich, Offengebliebenes (solange heute zu sehen ist) und die Erinnerung an die Sicherung.

import { rangeFor } from '../calendar.js';
import { openTasks } from '../planning.js';
import { el, icon } from '../ui.js';

const openLabel = (count) => (count === 1 ? '1 Eintrag ist offen geblieben' : `${count} Einträge sind offen geblieben`);

function syncNotice({ syncText, onOpenSettings }) {
  if (!syncText) return null;
  return el('button', { className: 'notice', attrs: { type: 'button' }, dataset: { key: 'notice-sync' }, on: { click: onOpenSettings } }, [
    icon('sync', 'icon icon-sm'), el('span', { className: 'notice-text', text: syncText }), icon('chevron-right', 'icon icon-sm'),
  ]);
}

function openNotice({ view, cursor, today, allEntries, actions }) {
  const { from, to } = rangeFor(view, cursor);
  const count = view === 'month' || today < from || today > to ? 0 : openTasks(allEntries, today).length;
  if (count === 0) return null;
  return el('button', { className: 'notice', attrs: { type: 'button' }, dataset: { key: 'notice-open' }, on: { click: actions.showLeftovers } }, [
    icon('task', 'icon icon-sm'), el('span', { className: 'notice-text', text: openLabel(count) }), icon('chevron-right', 'icon icon-sm'),
  ]);
}

function backupNotice({ backupText, onExport, onSnoozeBackup }) {
  if (!backupText) return null;
  return el('div', { className: 'notice', dataset: { key: 'notice-backup' } }, [
    icon('upload', 'icon icon-sm'),
    el('p', { className: 'notice-text', text: backupText }),
    el('button', { className: 'btn btn-quiet', attrs: { type: 'button' }, text: 'Später', on: { click: onSnoozeBackup } }),
    el('button', { className: 'btn', attrs: { type: 'button' }, text: 'Sichern', on: { click: onExport } }),
  ]);
}

/** @param {object} context wie für die Ansichten, dazu `backupText` (oder null), `onExport`, `onSnoozeBackup` und `onOpenSettings` */
export const renderNotices = (context) => [syncNotice(context), openNotice(context), backupNotice(context)].filter(Boolean);
