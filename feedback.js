// Rückmeldung nach einer Änderung: kurze Meldung unten (auf Wunsch mit Knopf, z. B. "Rückgängig"),
// Aufblinken der betroffenen Tage oder Einträge und Scrollen an die richtige Stelle.

import { stationLine } from './path.js';
import { $, el } from './ui.js';

const TOAST_MS = 2800;
const TOAST_WITH_ACTION_MS = 8000;
const FLASH_MS = 1600;
const REVEAL_GAP = 12;
const REVEAL_BOTTOM_GAP = 96;

let toastTimer = 0;

export function hideToast() {
  clearTimeout(toastTimer);
  $('#toast').hidden = true;
}

/** @param {string} text @param {{ label: string, run: () => void } | null} [action] */
export function showToast(text, action = null) {
  const toast = $('#toast');
  const button = action && el('button', {
    className: 'toast-action', attrs: { type: 'button' }, text: action.label, on: { click: () => { hideToast(); action.run(); } },
  });
  toast.replaceChildren(el('span', { text }), ...(button ? [button] : []));
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? TOAST_WITH_ACTION_MS : TOAST_MS);
}

/** Wer am Gerät "Bewegung reduzieren" eingestellt hat, bekommt keinen gleitenden Bildlauf. */
const scrollBehavior = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');

/** Unterkante der Werkzeugleiste, die beim Scrollen oben stehen bleibt. */
const toolbarBottom = () => Math.max(0, $('#toolbar').getBoundingClientRect().bottom);

/** Weg: Höhe im Bild, auf der die aktuelle Station steht, frei von Kopf und Tagesbanner, die oben stehen bleiben. */
export function currentStationLine() {
  const banner = $('#view .day-banner');
  const covered = banner ? parseFloat(getComputedStyle(banner).top) + banner.offsetHeight : 0;
  return stationLine(window.innerHeight, covered);
}

function scrollToStation(node, behavior) {
  window.scrollBy({ top: node.getBoundingClientRect().top - currentStationLine(), behavior });
}

/** Weg: die aktuelle Station in die Mitte holen; ist alles abgehakt, bleibt der Bildlauf, wo er ist. */
export function scrollToCurrentStation(behavior = scrollBehavior()) {
  const node = $('#view .station.is-now');
  if (node) scrollToStation(node, behavior);
}

/** Ein Element ins Bild holen: in der Wochenleiste waagrecht mittig, senkrecht unter die Werkzeugleiste. */
export function reveal(node) {
  if (node.matches('.station')) {
    scrollToStation(node, scrollBehavior());
    return;
  }
  const scroller = node.closest('.week-columns');
  const rect = node.getBoundingClientRect();
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    scroller.scrollBy({ left: rect.left - box.left - (box.width - rect.width) / 2, behavior: scrollBehavior() });
  }
  const top = toolbarBottom() + REVEAL_GAP;
  const visible = rect.top >= top && rect.top < window.innerHeight - REVEAL_BOTTOM_GAP;
  if (!visible) window.scrollBy({ top: rect.top - top, behavior: scrollBehavior() });
}

function flash(node) {
  node.classList.remove('is-flashing');
  void node.offsetWidth; // Animation neu starten, falls dieselbe Stelle gleich noch einmal blinkt
  node.classList.add('is-flashing');
  setTimeout(() => node.classList.remove('is-flashing'), FLASH_MS);
}

/** Lässt Tage (data-date) oder Einträge (data-key) in der Ansicht kurz aufblinken und holt den ersten ins Bild. */
export function highlight({ dates = [], ids = [] }) {
  const nodes = [...document.querySelectorAll('#view [data-date], #view [data-key]')]
    .filter((node) => dates.includes(node.dataset.date) || ids.includes(node.dataset.key));
  if (nodes[0]) reveal(nodes[0]);
  nodes.forEach(flash);
}

/** Wochenspalten, die nicht alle auf den Bildschirm passen (iPad hochkant): heute in die Mitte holen. */
export function centerToday() {
  const today = $('.week-columns .is-today');
  if (!today) return;
  const scroller = today.parentElement;
  scroller.scrollLeft = today.offsetLeft - scroller.offsetLeft - (scroller.clientWidth - today.offsetWidth) / 2;
}

/** Nach dem Blättern am Anfang der neuen Ansicht stehen, aber nie weiter nach oben springen als nötig. */
export function scrollToViewStart() {
  const hidden = $('#view').getBoundingClientRect().top - $('#toolbar').offsetHeight;
  if (hidden < 0) window.scrollBy({ top: hidden, behavior: 'instant' });
}

/** Tagesansicht: liegt "jetzt" oder der erste Eintrag unter dem Bildrand, dorthin scrollen. */
export function scrollToTimelineFocus() {
  const target = $('#view .now-line') ?? $('#view .block');
  if (!target) return;
  const { top } = target.getBoundingClientRect();
  if (top > window.innerHeight * 0.75) window.scrollBy({ top: top - window.innerHeight / 3, behavior: 'instant' });
}
