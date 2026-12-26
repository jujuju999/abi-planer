// Waagrecht wischen blättert (iPhone und iPad). Am Bildschirmrand gehört die Geste dem System (zurück).

const MIN_DISTANCE = 60;
const MAX_DURATION_MS = 600;
const MAX_SLOPE = 0.5;
const EDGE = 24;

/** @returns {number} 1 = nach links gewischt (weiter), -1 = nach rechts (zurück), 0 = kein Wischen */
export function swipeDirection(start, end, width) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const fromEdge = start.x < EDGE || start.x > width - EDGE;
  const isSwipe = Math.abs(dx) >= MIN_DISTANCE && Math.abs(dy) <= Math.abs(dx) * MAX_SLOPE && end.time - start.time <= MAX_DURATION_MS;
  return isSwipe && !fromEdge ? -Math.sign(dx) : 0;
}

/** Waagrecht scrollbare Bereiche (Wochenspalten auf dem iPad) behalten ihr eigenes Wischen. */
function isInsideScroller(target, root) {
  for (let node = target; node && node !== root; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** Beim Hineinzoomen verschiebt dieselbe Geste den Ausschnitt. */
const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1;

const pointOf = (touch, time) => ({ x: touch.clientX, y: touch.clientY, time });

/** @param {HTMLElement} root @param {(direction: number) => void} onStep */
export function initSwipe(root, onStep) {
  let start = null;
  root.addEventListener('touchstart', (event) => {
    const isPlain = event.touches.length === 1 && !isZoomed() && !isInsideScroller(event.target, root);
    start = isPlain ? pointOf(event.touches[0], event.timeStamp) : null;
  }, { passive: true });
  root.addEventListener('touchcancel', () => { start = null; }, { passive: true });
  root.addEventListener('touchend', (event) => {
    const direction = start ? swipeDirection(start, pointOf(event.changedTouches[0], event.timeStamp), innerWidth) : 0;
    start = null;
    if (direction !== 0) onStep(direction);
  }, { passive: true });
}
