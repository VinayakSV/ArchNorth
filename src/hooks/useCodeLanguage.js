import { useSyncExternalStore } from 'react';
import { CODE_LANG_KEY, createCodeLangStore } from '../lib/codeTabs';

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
    store = createCodeLangStore(browserStorage());
    window.addEventListener('storage', (event) => {
      if (event.key === CODE_LANG_KEY) store.reload();
    });
  }
  return store;
}

// The reader's code language (e.g. 'java' or 'python'), shared by every code-tabs group.
export default function useCodeLanguage() {
  const codeLangStore = getStore();
  const lang = useSyncExternalStore(codeLangStore.subscribe, codeLangStore.get);
  return [lang, codeLangStore.set];
}
