import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_KEY,
  CONSENT_VERSION,
  GA_MEASUREMENT_ID,
  createConsentStore,
  gaCookieNames,
  parseStoredConsent,
  serializeConsent,
} from './analyticsConsent.js';

// A localStorage stand-in. `failWrites` mimics a full or blocked storage.
function memoryStorage(initial = {}, { failWrites = false } = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem(k, v) {
      if (failWrites) throw new Error('QuotaExceededError');
      data[k] = String(v);
    },
    removeItem(k) {
      if (failWrites) throw new Error('SecurityError');
      delete data[k];
    },
  };
}
const FIXED_NOW = () => new Date('2026-12-07T10:00:00Z');

describe('constants', () => {
  it('uses the archnorth- key prefix and the ArchNorth GA property', () => {
    assert.equal(CONSENT_KEY, 'archnorth-analytics-consent');
    assert.match(GA_MEASUREMENT_ID, /^G-[A-Z0-9]{10}$/);
    assert.equal(GA_MEASUREMENT_ID, 'G-E6L04TDG50');
  });
});

describe('parseStoredConsent', () => {
  it('returns null when nothing is stored', () => {
    assert.equal(parseStoredConsent(null), null);
    assert.equal(parseStoredConsent(undefined), null);
    assert.equal(parseStoredConsent(''), null);
  });
  it('reads a saved choice', () => {
    assert.equal(parseStoredConsent(serializeConsent('granted', FIXED_NOW)), 'granted');
    assert.equal(parseStoredConsent(serializeConsent('denied', FIXED_NOW)), 'denied');
  });
  it('asks again after the consent version changes', () => {
    const old = JSON.stringify({ v: CONSENT_VERSION - 1, choice: 'granted', at: '2026-01-01T00:00:00.000Z' });
    assert.equal(parseStoredConsent(old), null);
  });
  it('treats broken, unknown or hostile values as no choice', () => {
    assert.equal(parseStoredConsent('{'), null);
    assert.equal(parseStoredConsent('granted'), null);
    assert.equal(parseStoredConsent('null'), null);
    assert.equal(parseStoredConsent('[]'), null);
    assert.equal(parseStoredConsent(JSON.stringify({ v: CONSENT_VERSION, choice: 'maybe' })), null);
    assert.equal(parseStoredConsent(JSON.stringify({ v: CONSENT_VERSION, choice: 'GRANTED' })), null);
    assert.equal(parseStoredConsent(JSON.stringify({ v: CONSENT_VERSION, choice: 'granted', pad: 'x'.repeat(5000) })), null);
  });
});

describe('serializeConsent', () => {
  it('stores the version, the choice and when it was made', () => {
    assert.deepEqual(JSON.parse(serializeConsent('granted', FIXED_NOW)), { v: CONSENT_VERSION, choice: 'granted', at: '2026-12-07T10:00:00.000Z' });
  });
  it('refuses anything but granted or denied', () => {
    assert.throws(() => serializeConsent('yes', FIXED_NOW), /granted or denied/);
  });
});

describe('gaCookieNames', () => {
  it('lists the two cookies GA4 sets for a property', () => {
    assert.deepEqual(gaCookieNames('G-E6L04TDG50'), ['_ga', '_ga_E6L04TDG50']);
  });
});

describe('createConsentStore', () => {
  it('starts with no choice, so the banner shows', () => {
    assert.equal(createConsentStore(memoryStorage(), FIXED_NOW).get(), null);
  });
  it('starts with the saved choice', () => {
    const storage = memoryStorage({ [CONSENT_KEY]: serializeConsent('denied', FIXED_NOW) });
    assert.equal(createConsentStore(storage, FIXED_NOW).get(), 'denied');
  });
  it('saves a choice and tells listeners once', () => {
    const storage = memoryStorage();
    const store = createConsentStore(storage, FIXED_NOW);
    let calls = 0;
    store.subscribe(() => { calls += 1; });
    store.set('granted');
    store.set('granted');
    assert.equal(store.get(), 'granted');
    assert.equal(calls, 1);
    assert.equal(parseStoredConsent(storage.data[CONSENT_KEY]), 'granted');
  });
  it('ignores invalid choices', () => {
    const store = createConsentStore(memoryStorage(), FIXED_NOW);
    store.set('yes');
    store.set(undefined);
    assert.equal(store.get(), null);
  });
  it('reset clears the saved choice, so the banner shows again', () => {
    const storage = memoryStorage({ [CONSENT_KEY]: serializeConsent('granted', FIXED_NOW) });
    const store = createConsentStore(storage, FIXED_NOW);
    store.reset();
    assert.equal(store.get(), null);
    assert.equal(storage.getItem(CONSENT_KEY), null);
  });
  it('still works when storage is blocked or full (choice kept for this visit)', () => {
    const blocked = createConsentStore(null, FIXED_NOW);
    blocked.set('denied');
    assert.equal(blocked.get(), 'denied');
    const full = createConsentStore(memoryStorage({}, { failWrites: true }), FIXED_NOW);
    full.set('granted');
    assert.equal(full.get(), 'granted');
    full.reset();
    assert.equal(full.get(), null);
  });
  it('reload picks up a choice made in another tab', () => {
    const storage = memoryStorage();
    const store = createConsentStore(storage, FIXED_NOW);
    storage.setItem(CONSENT_KEY, serializeConsent('denied', FIXED_NOW));
    store.reload();
    assert.equal(store.get(), 'denied');
  });
  it('unsubscribe stops notifications', () => {
    const store = createConsentStore(memoryStorage(), FIXED_NOW);
    let calls = 0;
    const off = store.subscribe(() => { calls += 1; });
    off();
    store.set('denied');
    assert.equal(calls, 0);
  });
});
