// Scrollen im Weg: heller Ring um die Station in der Bildschirmmitte und der Knopf "Jetzt" zurück zur aktuellen Station.

import { currentStationLine, scrollToCurrentStation } from './feedback.js';
import { $ } from './ui.js';

const HALF_COIN = 35;

const topOf = (node) => node.getBoundingClientRect().top;

function markNearest(stations, tops, line) {
  const distances = tops.map((top) => Math.abs(top - line));
  const nearest = distances.indexOf(Math.min(...distances));
  stations.forEach((node, i) => node.classList.toggle('is-focus', i === nearest));
}

/** Der Knopf erscheint nur, wenn die aktuelle Station nicht zu sehen ist; der Pfeil zeigt zu ihr. */
function updateJump(jump, node, top) {
  if (!node) {
    jump.hidden = true;
    return;
  }
  const isAbove = top < node.closest('.path-day').querySelector('.day-banner').getBoundingClientRect().bottom;
  const isBelow = top > window.innerHeight - $('#tabbar').offsetHeight - HALF_COIN;
  jump.hidden = !isAbove && !isBelow;
  jump.classList.toggle('is-below', isBelow);
}

/** @returns {() => void} nach jedem Zeichnen aufrufen */
export function initPathScroll() {
  const jump = $('#jump-now');
  const update = () => {
    const stations = [...document.querySelectorAll('#view .station')];
    const tops = stations.map(topOf); // erst alles messen, dann ändern
    const line = currentStationLine();
    const current = stations.findIndex((node) => node.classList.contains('is-now'));
    updateJump(jump, stations[current], tops[current]);
    markNearest(stations, tops, line);
  };
  let isWaiting = false;
  window.addEventListener('scroll', () => {
    if (isWaiting) return;
    isWaiting = true;
    requestAnimationFrame(() => { isWaiting = false; update(); });
  }, { passive: true });
  window.addEventListener('resize', update);
  new ResizeObserver(update).observe($('#quick')); // die Vorschau schiebt den Weg, ohne dass jemand scrollt
  jump.addEventListener('click', () => scrollToCurrentStation());
  return update;
}
