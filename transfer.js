// Daten exportieren (JSON über das Teilen-Menü, also auch AirDrop; sonst Download) und importieren
// (zusammenführen per id, der neuere Stand nach `updated` gewinnt). Logik in backup.js.

import { adoptSettings, backupFileName, createBackup, importSummary, mergeEntries, parseBackup } from './backup.js';
import { openDialog, showMessage } from './dialog.js';
import { countLabel, el } from './ui.js';

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const REVOKE_DELAY_MS = 10000;
const SHARE_TITLE = 'Abi-Planer – Sicherung';

function download(file) {
  const url = URL.createObjectURL(file);
  el('a', { attrs: { href: url, download: file.name } }).click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

const canShareFile = (file) => Boolean(navigator.canShare?.({ files: [file] }));
const share = (file) => navigator.share({ files: [file], title: SHARE_TITLE });

/** Safari verlangt das Teilen direkt nach einem Tipp; kam es nicht dazu, bietet dieses Fenster einen zweiten an. */
function offerShareTap(file, count, notify) {
  openDialog({
    title: 'Sicherung ist fertig',
    body: `${countLabel(count)} in „${file.name}“. Tippe auf Teilen, um sie z. B. per AirDrop oder in „Dateien“ zu sichern.`,
    actions: [
      { label: 'Abbrechen' },
      {
        label: 'Teilen',
        primary: true,
        onClick: async ({ close }) => {
          try {
            await share(file);
            close('shared');
            notify(`Sicherung geteilt: ${countLabel(count)}`);
          } catch (error) {
            if (error.name === 'AbortError') return;
            close('failed');
            download(file);
            notify(`Sicherung heruntergeladen: ${countLabel(count)}`);
          }
        },
      },
    ],
  });
}

async function shareOrDownload(file, count, notify) {
  if (!canShareFile(file)) {
    download(file);
    notify(`Sicherung heruntergeladen: ${countLabel(count)}`);
    return;
  }
  try {
    await share(file);
    notify(`Sicherung geteilt: ${countLabel(count)}`);
  } catch (error) {
    if (error.name === 'AbortError') return;
    if (error.name !== 'NotAllowedError') throw error;
    offerShareTap(file, count, notify);
  }
}

/** @param {{ entries: object[], settings: object, today: string, notify: (text: string) => void }} options */
export async function exportData({ entries, settings, today, notify }) {
  try {
    const backup = createBackup({ entries, settings, now: new Date() });
    const file = new File([JSON.stringify(backup, null, 2)], backupFileName(today), { type: 'application/json' });
    await shareOrDownload(file, entries.length, notify);
  } catch (error) {
    showMessage('Export fehlgeschlagen', `Die Sicherung konnte nicht erstellt werden. (${error.message})`);
  }
}

async function readFile(file) {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Die Datei ist zu groß für eine Sicherung vom Abi-Planer.');
  return file.text();
}

/** @param {{ entries: object[], settings: object, file: File, planner: object, isSynced: boolean }} options isSynced: Der Abgleich läuft. */
export async function importData({ entries, settings, file, planner, isSynced }) {
  let written = false;
  try {
    const parsed = parseBackup(await readFile(file));
    const { toWrite, ...counts } = mergeEntries(entries, parsed.entries, isSynced ? Date.now() : null);
    if (toWrite.length > 0) await planner.commit({ put: toWrite });
    written = true;
    const settingsAdopted = adoptSettings(settings, parsed.settings);
    if (settingsAdopted) await planner.saveSettings(parsed.settings);
    const lines = importSummary({ ...counts, invalid: parsed.invalid, settingsAdopted });
    openDialog({ title: 'Import abgeschlossen', body: el('div', { className: 'import-summary' }, lines.map((text) => el('p', { text }))) });
  } catch (error) {
    const state = written ? 'Die Einträge sind übernommen, danach ging etwas schief.' : 'Nichts wurde verändert.';
    showMessage('Import fehlgeschlagen', `${state} ${error.message}`);
  }
}
