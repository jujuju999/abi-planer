// swipe.js: Wischen zum Blättern.

import { swipeDirection } from '../swipe.js';
import { assertEqual, test } from './harness.js';

const WIDTH = 390;
const swipe = (from, to, ms = 200) => swipeDirection({ x: from[0], y: from[1], time: 0 }, { x: to[0], y: to[1], time: ms }, WIDTH);

test('swipeDirection: nach links weiter, nach rechts zurück', () => {
  assertEqual([swipe([300, 400], [180, 410]), swipe([100, 400], [220, 390])], [1, -1]);
});
test('swipeDirection: Scrollen, kurze, langsame und schräge Bewegungen zählen nicht', () => {
  assertEqual(swipe([200, 400], [190, 200]), 0, 'senkrecht');
  assertEqual(swipe([200, 400], [160, 400]), 0, 'zu kurz');
  assertEqual(swipe([300, 400], [180, 400], 900), 0, 'zu langsam');
  assertEqual(swipe([300, 400], [200, 460]), 0, 'schräg');
});
test('swipeDirection: am Bildschirmrand gehört die Geste dem System', () => {
  assertEqual([swipe([10, 400], [200, 400]), swipe([385, 400], [200, 400])], [0, 0]);
});
