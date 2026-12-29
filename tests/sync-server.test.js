// sync-server.js: Antworten der Datenbank und Verbindungsabbrüche. Es geht keine Anfrage hinaus.

import { SYNC_URL, callServer } from '../sync-server.js';
import { assertEqual, test } from './harness.js';

/** Führt etwas mit einer Attrappe für fetch aus. @returns {Promise<{ result: any, error: Error | null, asked: string[] }>} */
async function withAnswer(answer, work) {
  const original = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => { asked.push(url); return answer(); };
  try { return { result: await work(), error: null, asked }; } catch (error) { return { result: null, error, asked }; } finally { globalThis.fetch = original; }
}
const sync = () => callServer('planner_sync', { p_items: [] });
const json = (status, body) => () => new Response(JSON.stringify(body), { status });
const cutOff = () => new Response(new ReadableStream({ start(stream) { stream.enqueue(new Uint8Array([123])); stream.error(new TypeError('Load failed')); } }));

test('callServer: liefert die Antwort, ohne Inhalt null, und fragt nur die eigene Datenbank', async () => {
  const { result, asked } = await withAnswer(json(200, { rev: 3, items: [] }), sync);
  assertEqual([result, asked], [{ rev: 3, items: [] }, [`${SYNC_URL}/rest/v1/rpc/planner_sync`]]);
  const empty = [await withAnswer(() => new Response(null, { status: 204 }), sync), await withAnswer(json(200, null), sync)];
  assertEqual(empty.map(({ result: nothing, error }) => [nothing, error]), [[null, null], [null, null]]);
});
test('callServer: Fehler der Datenbank stehen auf Deutsch da', async () => {
  const known = await withAnswer(json(400, { code: 'P0001', message: 'planner_unknown_space' }), sync);
  assertEqual([known.error.message, known.error.code], ['Zu diesem Code gibt es keinen Abgleich.', 'planner_unknown_space']);
  const unknown = await withAnswer(() => new Response('<html>', { status: 503 }), sync);
  assertEqual([unknown.error.message.startsWith('Der Abgleich antwortet gerade nicht (503)'), unknown.error.code], [true, undefined]);
  const page = await withAnswer(() => new Response('<html>', { status: 200 }), sync);
  assertEqual([page.result, page.error?.name], [null, 'SyncError'], 'eine Seite statt einer Antwort, z. B. vom WLAN');
});
test('callServer: keine Verbindung oder eine abgebrochene Antwort zählen als offline', async () => {
  const errors = [await withAnswer(() => { throw new TypeError('Failed to fetch'); }, sync), await withAnswer(cutOff, sync)];
  assertEqual(errors.map(({ error }) => [error.code, error.message.startsWith('Keine Verbindung')]), [['offline', true], ['offline', true]]);
});
