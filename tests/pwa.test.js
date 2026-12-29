// pwa.js und sw.js: Anleitung, Offline-Liste.

import * as pwa from '../pwa.js';
import { SYNC_URL } from '../sync-server.js';
import { assertEqual, test } from './harness.js';

test('shouldShowInstallHint: nur auf iPhone/iPad im Browser und nur bis zum Ausblenden', () => {
  const base = { apple: true, standalone: false, dismissed: false };
  assertEqual(pwa.shouldShowInstallHint(base), true);
  assertEqual(pwa.shouldShowInstallHint({ ...base, standalone: true }), false);
  assertEqual(pwa.shouldShowInstallHint({ ...base, dismissed: true }), false);
  assertEqual(pwa.shouldShowInstallHint({ ...base, apple: false }), false);
});
test('isAppleTouchDevice: iPhone, iPad (auch mit Mac-Kennung) ja, Mac und Android nein', () => {
  assertEqual(pwa.isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }), true);
  assertEqual(pwa.isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), true);
  assertEqual(pwa.isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }), false);
  assertEqual(pwa.isAppleTouchDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 }), false);
});

// ---------- Service Worker: Offline-Liste vollständig ----------
test('sw.js cacht jedes Modul, jedes Stylesheet und jedes Icon der App', async () => {
  const swText = await (await fetch('./sw.js', { cache: 'no-store' })).text();
  const assets = JSON.parse(swText.match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const needed = new Set(['./', './index.html', './manifest.json']);
  const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
  for (const [, href] of html.matchAll(/(?:href|src)="(\.\/[^"#]+)"/g)) needed.add(href);
  const manifest = await (await fetch('./manifest.json', { cache: 'no-store' })).json();
  for (const icon of manifest.icons) needed.add(`./${icon.src.replace(/^\.\//, '')}`);
  const base = new URL('./', location.href).href;
  const queue = ['./app.js'];
  while (queue.length) {
    const file = queue.pop();
    needed.add(file);
    const code = await (await fetch(file, { cache: 'no-store' })).text();
    for (const [, rel] of code.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const path = `./${new URL(rel, new URL(file, base)).href.slice(base.length)}`;
      if (!needed.has(path) && !queue.includes(path)) queue.push(path);
    }
  }
  const missing = [...needed].filter((path) => !assets.includes(path));
  assertEqual(missing, []);
  for (const path of assets) {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${path} fehlt (${response.status})`);
  }
});

// ---------- Keine fremden Hosts außer der eigenen Datenbank ----------
test('index.html erlaubt dem Browser nur die eigene Adresse und für den Abgleich die eigene Datenbank', async () => {
  const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
  const page = new DOMParser().parseFromString(html, 'text/html');
  const policy = page.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? '';
  const rules = Object.fromEntries(policy.split(';').map((rule) => rule.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));
  assertEqual(rules['default-src'], ["'none'"], 'was nicht erlaubt ist, ist verboten');
  assertEqual(rules['script-src'], ["'self'"], 'kein eingebettetes JavaScript');
  assertEqual(rules['connect-src'], ["'self'", SYNC_URL], 'Anfragen nur an die eigene Datenbank');
  const foreign = Object.entries(rules).filter(([name]) => name !== 'connect-src').flatMap(([, sources]) => sources)
    .filter((source) => !["'self'", "'none'", "'unsafe-inline'"].includes(source));
  assertEqual(foreign, [], 'keine fremde Adresse');
});
