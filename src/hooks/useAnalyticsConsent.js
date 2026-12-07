import { useSyncExternalStore } from 'react';
import { CONSENT_KEY, createConsentStore } from '../lib/analyticsConsent';
import { clearAnalyticsCookies, isAnalyticsLoaded } from '../lib/analytics';

let store;

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null; // reading localStorage itself throws when site data is blocked
  }
}

function getStore() {
  if (!store) {
    store = createConsentStore(browserStorage());
    window.addEventListener('storage', (event) => {
      if (event.key === CONSENT_KEY) store.reload();
    });
  }
  return store;
}

// The visitor's analytics choice: 'granted', 'denied', or null (not asked yet).
export default function useAnalyticsConsent() {
  const consentStore = getStore();
  const choice = useSyncExternalStore(consentStore.subscribe, consentStore.get);
  return {
    choice,
    allow: () => consentStore.set('granted'),
    decline() {
      const wasLoaded = isAnalyticsLoaded();
      consentStore.set('denied');
      clearAnalyticsCookies();
      // Google's script can't be unloaded; a reload starts this visit without it.
      if (wasLoaded) window.location.reload();
    },
    reset: () => consentStore.reset(),
  };
}
