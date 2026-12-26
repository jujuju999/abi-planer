// Spracherkennung des Browsers (de-DE) für den Mikrofon-Button der Schnelleingabe.
// Startet nur nach einem Tipp aufs Mikrofon, nie von selbst (siehe Ausnahme in CLAUDE.md).

const SpeechRecognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;

export const canListen = SpeechRecognition !== null;
export const KEYBOARD_MIC_HINT = 'Tippe auf das Mikrofon der Tastatur und sprich einfach.';

const LISTENING_HINT = 'Ich höre zu … sprich einfach.';
const ERROR_HINTS = Object.freeze({
  'not-allowed': 'Das Mikrofon ist nicht freigegeben. Erlaube es in den Browser-Einstellungen oder tippe einfach.',
  'service-not-allowed': `Die Spracherkennung geht hier nicht. ${KEYBOARD_MIC_HINT}`,
  'no-speech': 'Nichts gehört. Tippe noch mal aufs Mikrofon.',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network: `Die Spracherkennung ist gerade nicht erreichbar. ${KEYBOARD_MIC_HINT}`,
});

/**
 * toggle startet oder beendet das Zuhören; cancel bricht ab, danach kommt kein Text mehr.
 * @param {{ onText: (spoken: string) => void, onListening: (listening: boolean) => void, onHint: (text: string) => void }} handlers
 * onText bekommt laufend alles, was seit dem Start gesprochen wurde.
 */
export function createDictation({ onText, onListening, onHint }) {
  let recognition = null;

  function finish(hint) {
    recognition = null;
    onListening(false);
    onHint(hint);
  }

  function start() {
    let hint = '';
    recognition = new SpeechRecognition();
    recognition.lang = 'de-DE';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => onText([...event.results].map((result) => result[0].transcript).join('').trim());
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') hint = ERROR_HINTS[event.error] ?? `Die Spracherkennung hat nicht geklappt (${event.error}).`;
    };
    recognition.onend = () => finish(hint);
    try {
      recognition.start();
      onListening(true);
      onHint(LISTENING_HINT);
    } catch (error) {
      finish(`Die Spracherkennung ließ sich nicht starten (${error.message}).`);
    }
  }

  return {
    toggle: () => (recognition ? recognition.stop() : start()),
    cancel() {
      if (!recognition) return;
      recognition.onresult = null;
      recognition.abort();
    },
  };
}
