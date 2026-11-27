// Code tabs: one example shown in several languages (e.g. Java and Python), with the
// reader's choice shared by every tab group and remembered on this device.
//
// Authoring: wrap two or more fenced blocks in <div class="code-tabs"> ... </div>, with a
// blank line after the opening tag and around each block. Anything else in the group
// makes it render as plain blocks instead, so content never disappears.

export const CODE_LANG_KEY = 'archnorth-code-lang';
export const DEFAULT_CODE_LANG = 'java';

// The saved value comes from the browser, so it is treated as untrusted input.
const LANG_ID = /^[a-z0-9_]{1,24}$/;

const LABELS = {
  java: 'Java', python: 'Python', typescript: 'TypeScript', javascript: 'JavaScript',
  kotlin: 'Kotlin', go: 'Go', bash: 'Shell', sql: 'SQL',
};

const isLangId = (value) => typeof value === 'string' && LANG_ID.test(value);

export function parseStoredLang(raw) {
  return isLangId(raw) ? raw : DEFAULT_CODE_LANG;
}

export function langLabel(lang) {
  return LABELS[lang] ?? lang;
}

export function pickActiveLang(available, preferred) {
  return available.includes(preferred) ? preferred : available[0];
}

const isBlankText = (node) => node.type === 'text' && !node.value.trim();

function textOf(node) {
  if (node.type === 'text') return node.value;
  return (node.children ?? []).map(textOf).join('');
}

function fencedLang(pre) {
  if (pre.type !== 'element' || pre.tagName !== 'pre') return null;
  const code = pre.children?.find((child) => child.type === 'element' && child.tagName === 'code');
  const match = code?.properties?.className
    ?.map((name) => /^language-(\w+)$/.exec(name))
    .find(Boolean);
  const lang = match?.[1];
  return lang && lang !== 'mermaid' ? { lang, code: textOf(code).replace(/\n$/, '') } : null;
}

// Reads a <div class="code-tabs"> hast node. Returns [{ lang, code }] for a valid group,
// or null when the group should render as ordinary markdown.
export function codeBlocksFromHast(node) {
  const blocks = [];
  for (const child of node?.children ?? []) {
    if (isBlankText(child) || child.type === 'comment') continue;
    const block = fencedLang(child);
    if (!block) return null;
    blocks.push(block);
  }
  const distinct = new Set(blocks.map((block) => block.lang)).size === blocks.length;
  return blocks.length >= 2 && distinct ? blocks : null;
}

function readSaved(storage) {
  try {
    return storage?.getItem(CODE_LANG_KEY) ?? null;
  } catch {
    return null; // storage blocked (privacy mode, disabled cookies): use the default
  }
}

function save(storage, lang) {
  try {
    storage?.setItem(CODE_LANG_KEY, lang);
  } catch {
    // Storage full or blocked: the choice still applies until the page reloads.
  }
}

export function createCodeLangStore(storage) {
  let current = parseStoredLang(readSaved(storage));
  const listeners = new Set();
  const update = (next) => {
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  };

  return {
    get: () => current,
    set(lang) {
      if (!isLangId(lang) || lang === current) return;
      save(storage, lang);
      update(lang);
    },
    // Another tab saved a different choice.
    reload: () => update(parseStoredLang(readSaved(storage))),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
