// Test-Unterbau für tests.html: Tests sammeln, vergleichen, Beispieldaten. Ohne Bibliothek.

import * as db from '../db.js';

const registry = [];

export const test = (name, fn) => registry.push({ name, fn });

export function assertEqual(actual, expected, message = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}\nerwartet: ${e}\nerhalten: ${a}`);
}

export function assertThrows(fn, message = 'Fehler erwartet') {
  try { fn(); } catch { return; }
  throw new Error(message);
}

/** Attrappe für localStorage. */
export function fakeStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

/** Eintrag ohne Prüfung, für die Kalenderlogik. */
export const sample = (fields) => ({
  id: Math.random().toString(36).slice(2), date: '2026-12-14', title: 'x', subject: 'mathe',
  kind: 'aufgabe', time: '', dur: 0, prio: false, done: false, note: '', created: 0, updated: 0, ...fields,
});

/** Geprüfter Eintrag mit fester id und festem Zeitstempel, für Sicherung und Zusammenführen. */
export const entryAt = (fields, updated) => ({ ...db.createEntry({ date: '2027-01-11', title: 'X', ...fields }, updated), id: fields.id ?? 'e1' });

export async function runTests() {
  const results = [];
  for (const { name, fn } of registry) {
    try { await fn(); results.push({ name, ok: true }); }
    catch (error) { results.push({ name, ok: false, message: error.message }); }
  }
  return results;
}
