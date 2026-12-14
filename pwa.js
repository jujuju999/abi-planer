// PWA: Service Worker mit Update-Hinweis, Anleitung "Teilen → Zum Home-Bildschirm".
// Auf dem Entwicklungsrechner (127.0.0.1/localhost) ist der Service Worker aus, damit nie alte Dateien
// laufen; mit "?sw" in der Adresse lässt er sich dort zum Testen einschalten.

import { el, icon } from './ui.js';

const DEV_HOSTS = Object.freeze(['localhost', '127.0.0.1', '[::1]']);
const HINT_KEY = 'abi-planer.installHint';
const HINT_DISMISSED = 'dismissed';

// ---------- Reine Regeln (getestet in tests.html) ----------

/** iPhone oder iPad – iPadOS meldet sich wie ein Mac, hat aber Touch. */
export function isAppleTouchDevice({ userAgent, maxTouchPoints }) {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

export const shouldShowInstallHint = ({ apple, standalone, dismissed }) => apple && !standalone && !dismissed;

export const isStandalone = () => globalThis.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// ---------- Service Worker ----------

function swWanted() {
  return !DEV_HOSTS.includes(location.hostname) || new URLSearchParams(location.search).has('sw');
}

/** Auf dem Entwicklungsrechner ohne "?sw": alte Registrierung und Offline-Speicher entfernen. */
async function removeDevWorker() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith('abi-planer-')).map((name) => caches.delete(name)));
}

// Neu geladen wird nur, wenn man auf "Neue Version – neu laden" getippt hat. Beim allerersten Besuch
// übernimmt der Worker die Seite ebenfalls (clients.claim); ein Neuladen würde dann Getipptes löschen.
let updateRequested = false;

function watchForUpdates(registration, onUpdate) {
  // Nur ein Update anbieten, wenn schon eine Fassung läuft (nicht beim allerersten Laden).
  const offer = (worker) => {
    if (!worker || !navigator.serviceWorker.controller) return;
    onUpdate(() => {
      updateRequested = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
    });
  };
  offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker);
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // Offline schlägt die Prüfung fehl; das ist normal, beim nächsten Öffnen wird erneut geprüft.
    registration.update().catch(() => undefined);
  });
}

/**
 * @param {{ onUpdate: (apply: () => void) => void, onError: (message: string) => void }} handlers
 */
export async function registerServiceWorker({ onUpdate, onError }) {
  if (!('serviceWorker' in navigator)) return;
  try {
    if (!swWanted()) {
      await removeDevWorker();
      return;
    }
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !updateRequested) return;
      reloading = true;
      location.reload();
    });
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    watchForUpdates(registration, onUpdate);
  } catch (error) {
    onError(`Offline-Betrieb nicht verfügbar: ${error.message}`);
  }
}

// ---------- Anleitung "Zum Home-Bildschirm" ----------

function readDismissed() {
  try {
    return localStorage.getItem(HINT_KEY) === HINT_DISMISSED;
  } catch {
    return false;
  }
}

function storeDismissed() {
  try {
    localStorage.setItem(HINT_KEY, HINT_DISMISSED);
  } catch {
    // Ohne Speicher erscheint die Anleitung beim nächsten Start wieder – mehr passiert nicht.
  }
}

function hintContent(onClose) {
  return [
    el('img', { className: 'install-hint-icon', attrs: { src: './icons/apple-touch-icon.png', alt: '', width: '44', height: '44' } }),
    el('div', { className: 'install-hint-text' }, [
      el('h2', { text: 'Als App auf den Home-Bildschirm' }),
      el('p', {}, [
        'Tippe in Safari auf ',
        el('span', { className: 'install-hint-step' }, [icon('share', 'icon icon-sm'), 'Teilen']),
        ' und dann auf ',
        el('span', { className: 'install-hint-step' }, [icon('add-box', 'icon icon-sm'), 'Zum Home-Bildschirm']),
        '. Danach startet der Abi-Planer wie eine App, auch offline.',
      ]),
    ]),
    el('button', {
      className: 'icon-btn install-hint-close',
      attrs: { type: 'button', 'aria-label': 'Anleitung ausblenden', title: 'Ausblenden' },
      on: { click: onClose },
    }, [icon('close')]),
  ];
}

/** Zeigt die Anleitung einmalig (bis zum Ausblenden), nur auf iPhone/iPad und nicht in der installierten App. */
export function initInstallHint(root, { force = false } = {}) {
  const show = force || shouldShowInstallHint({
    apple: isAppleTouchDevice(navigator),
    standalone: isStandalone(),
    dismissed: readDismissed(),
  });
  if (!show) {
    root.hidden = true;
    return;
  }
  root.replaceChildren(...hintContent(() => {
    storeDismissed();
    root.hidden = true;
  }));
  root.hidden = false;
}
