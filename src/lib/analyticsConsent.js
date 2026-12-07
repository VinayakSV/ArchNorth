// The visitor's analytics choice. Google Analytics loads only after the visitor allows it
// ("basic" consent): before that, nothing is sent to Google. Pure logic, tested in analyticsConsent.test.js.

// The ArchNorth Google account's GA4 property. The only place this ID lives.
export const GA_MEASUREMENT_ID = 'G-E6L04TDG50';
export const CONSENT_KEY = 'archnorth-analytics-consent';
// Bump when what ArchNorth collects changes: every visitor is asked again.
export const CONSENT_VERSION = 1;

const CHOICES = new Set(['granted', 'denied']);
const MAX_STORED_LENGTH = 512; // a real value is about 70 characters

// 'granted' | 'denied' | null (no valid choice yet, so ask).
export function parseStoredConsent(raw) {
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_STORED_LENGTH) return null;
  try {
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
    if (saved.v !== CONSENT_VERSION || !CHOICES.has(saved.choice)) return null;
    return saved.choice;
  } catch {
    return null;
  }
}

export function serializeConsent(choice, now = () => new Date()) {
  if (!CHOICES.has(choice)) throw new Error('A consent choice must be granted or denied');
  return JSON.stringify({ v: CONSENT_VERSION, choice, at: now().toISOString() });
}

// GA4 sets _ga and _ga_<property ID without "G-">.
export function gaCookieNames(measurementId) {
  return ['_ga', `_ga_${measurementId.replace(/^G-/, '')}`];
}

function readSaved(storage) {
  try {
    return storage ? storage.getItem(CONSENT_KEY) : null;
  } catch {
    return null;
  }
}

function write(storage, apply) {
  try {
    if (storage) apply(storage);
  } catch {
    // Blocked or full storage: the choice still holds for this visit.
  }
}

export function createConsentStore(storage, now = () => new Date()) {
  let current = parseStoredConsent(readSaved(storage));
  const listeners = new Set();
  const update = (next) => {
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  };

  return {
    get: () => current,
    set(choice) {
      if (!CHOICES.has(choice) || choice === current) return;
      write(storage, (s) => s.setItem(CONSENT_KEY, serializeConsent(choice, now)));
      update(choice);
    },
    // Forget the choice, so the banner asks again.
    reset() {
      write(storage, (s) => s.removeItem(CONSENT_KEY));
      update(null);
    },
    // Another tab saved a different choice.
    reload: () => update(parseStoredConsent(readSaved(storage))),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
