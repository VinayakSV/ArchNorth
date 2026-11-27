import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import {
  CODE_LANG_KEY,
  DEFAULT_CODE_LANG,
  codeBlocksFromHast,
  createCodeLangStore,
  langLabel,
  parseStoredLang,
  pickActiveLang,
} from './codeTabs.js';

// Same plugins as MarkdownViewer, so these tests see the tree the app renders.
function toHast(markdown) {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw);
  return processor.runSync(processor.parse(markdown));
}

function findCodeTabGroups(tree) {
  const groups = [];
  (function walk(node) {
    if (node.type === 'element' && node.tagName === 'div' && node.properties?.className?.includes('code-tabs')) groups.push(node);
    for (const child of node.children ?? []) walk(child);
  })(tree);
  return groups;
}

const fence = (lang, body) => ['```' + lang, body, '```'].join('\n');
const group = (...blocks) => ['<div class="code-tabs">', '', ...blocks.flatMap((b) => [b, '']), '</div>'].join('\n');

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
  };
}

const throwingStorage = {
  getItem() { throw new Error('SecurityError: storage blocked'); },
  setItem() { throw new Error('QuotaExceededError'); },
};

describe('parseStoredLang', () => {
  it('falls back to Java when nothing was saved', () => {
    assert.equal(parseStoredLang(null), DEFAULT_CODE_LANG);
    assert.equal(parseStoredLang(undefined), DEFAULT_CODE_LANG);
    assert.equal(parseStoredLang(''), DEFAULT_CODE_LANG);
    assert.equal(DEFAULT_CODE_LANG, 'java');
  });

  it('keeps a saved language id', () => {
    assert.equal(parseStoredLang('python'), 'python');
    assert.equal(parseStoredLang('typescript'), 'typescript');
  });

  it('rejects anything that is not a plain language id', () => {
    for (const bad of ['<script>alert(1)</script>', 'py thon', ' python', 'Python', 'a'.repeat(25), '🐍', 42, {}, ['python']]) {
      assert.equal(parseStoredLang(bad), DEFAULT_CODE_LANG, `should reject ${JSON.stringify(bad)}`);
    }
  });
});

describe('pickActiveLang', () => {
  it('shows the preferred language when the group has it', () => {
    assert.equal(pickActiveLang(['java', 'python'], 'python'), 'python');
  });

  it('shows the first tab when the group lacks the preferred language', () => {
    assert.equal(pickActiveLang(['java', 'python'], 'go'), 'java');
    assert.equal(pickActiveLang(['typescript', 'python'], 'java'), 'typescript');
  });
});

describe('langLabel', () => {
  it('names the common languages properly and passes others through', () => {
    assert.equal(langLabel('java'), 'Java');
    assert.equal(langLabel('python'), 'Python');
    assert.equal(langLabel('typescript'), 'TypeScript');
    assert.equal(langLabel('rust'), 'rust');
  });
});

describe('codeBlocksFromHast', () => {
  it('extracts each fenced block with its language and exact code', () => {
    const java = 'String note = "₹1,499 refund";\nSystem.out.println(note);';
    const python = 'note = "₹1,499 refund 📦"\nprint(note)';
    const [tabs] = findCodeTabGroups(toHast(group(fence('java', java), fence('python', python))));
    assert.deepEqual(codeBlocksFromHast(tabs), [
      { lang: 'java', code: java },
      { lang: 'python', code: python },
    ]);
  });

  it('keeps blank lines and indentation inside the code', () => {
    const python = 'def total(items):\n\n    return sum(items)';
    const [tabs] = findCodeTabGroups(toHast(group(fence('java', 'int x = 1;'), fence('python', python))));
    assert.equal(codeBlocksFromHast(tabs)[1].code, python);
  });

  it('accepts three languages', () => {
    const [tabs] = findCodeTabGroups(toHast(group(fence('java', 'a();'), fence('python', 'a()'), fence('typescript', 'a();'))));
    assert.deepEqual(codeBlocksFromHast(tabs).map((b) => b.lang), ['java', 'python', 'typescript']);
  });

  it('returns null for a group with only one block, so it renders as a normal block', () => {
    const [tabs] = findCodeTabGroups(toHast(group(fence('java', 'a();'))));
    assert.equal(codeBlocksFromHast(tabs), null);
  });

  it('returns null when two blocks share a language', () => {
    const [tabs] = findCodeTabGroups(toHast(group(fence('java', 'a();'), fence('java', 'b();'))));
    assert.equal(codeBlocksFromHast(tabs), null);
  });

  it('returns null when the group holds anything other than code blocks', () => {
    const withProse = ['<div class="code-tabs">', '', fence('java', 'a();'), '', 'Some prose.', '', fence('python', 'a()'), '', '</div>'].join('\n');
    const [tabs] = findCodeTabGroups(toHast(withProse));
    assert.equal(codeBlocksFromHast(tabs), null);
  });

  it('returns null for a block without a language or a mermaid diagram', () => {
    const [noLang] = findCodeTabGroups(toHast(group(fence('', 'a();'), fence('python', 'a()'))));
    assert.equal(codeBlocksFromHast(noLang), null);
    const [mermaid] = findCodeTabGroups(toHast(group(fence('mermaid', 'graph LR; A-->B'), fence('python', 'a()'))));
    assert.equal(codeBlocksFromHast(mermaid), null);
  });

  it('returns null for an empty or missing node', () => {
    assert.equal(codeBlocksFromHast(undefined), null);
    assert.equal(codeBlocksFromHast({ type: 'element', tagName: 'div', children: [] }), null);
  });
});

describe('createCodeLangStore', () => {
  it('starts from the saved choice, or Java', () => {
    assert.equal(createCodeLangStore(memoryStorage({ [CODE_LANG_KEY]: 'python' })).get(), 'python');
    assert.equal(createCodeLangStore(memoryStorage()).get(), 'java');
    assert.equal(createCodeLangStore(memoryStorage({ [CODE_LANG_KEY]: '<b>x</b>' })).get(), 'java');
  });

  it('saves a new choice and tells every subscriber once', () => {
    const storage = memoryStorage();
    const store = createCodeLangStore(storage);
    let calls = 0;
    store.subscribe(() => { calls += 1; });
    store.set('python');
    assert.equal(store.get(), 'python');
    assert.equal(storage.data[CODE_LANG_KEY], 'python');
    assert.equal(calls, 1);
    store.set('python');
    assert.equal(calls, 1, 'setting the same language again changes nothing');
  });

  it('stops notifying after unsubscribe', () => {
    const store = createCodeLangStore(memoryStorage());
    let calls = 0;
    const unsubscribe = store.subscribe(() => { calls += 1; });
    unsubscribe();
    store.set('python');
    assert.equal(calls, 0);
  });

  it('ignores an invalid choice instead of saving it', () => {
    const storage = memoryStorage();
    const store = createCodeLangStore(storage);
    store.set('not a language');
    assert.equal(store.get(), 'java');
    assert.equal(CODE_LANG_KEY in storage.data, false);
  });

  it('still works in memory when storage is blocked or full', () => {
    const store = createCodeLangStore(throwingStorage);
    assert.equal(store.get(), 'java');
    store.set('python');
    assert.equal(store.get(), 'python');
  });

  it('works with no storage at all', () => {
    const store = createCodeLangStore(null);
    store.set('python');
    assert.equal(store.get(), 'python');
  });

  it('picks up a change saved by another tab', () => {
    const storage = memoryStorage();
    const store = createCodeLangStore(storage);
    let calls = 0;
    store.subscribe(() => { calls += 1; });
    storage.setItem(CODE_LANG_KEY, 'python');
    store.reload();
    assert.equal(store.get(), 'python');
    assert.equal(calls, 1);
    store.reload();
    assert.equal(calls, 1, 'no change, no notification');
  });
});

describe('lesson content', () => {
  const contentDir = fileURLToPath(new URL('../content/', import.meta.url));
  const lessons = readdirSync(contentDir, { recursive: true })
    .filter((file) => file.endsWith('.md'))
    .map((file) => ({ file, text: readFileSync(join(contentDir, file), 'utf8') }))
    .filter(({ text }) => text.includes('class="code-tabs"'));

  it('has at least one lesson using code tabs', () => {
    assert.ok(lessons.length > 0);
  });

  for (const { file, text } of lessons) {
    it(`every code-tabs group in ${file} renders as tabs`, () => {
      const opened = text.split('<div class="code-tabs">').length - 1;
      const groups = findCodeTabGroups(toHast(text));
      assert.equal(groups.length, opened, 'each <div class="code-tabs"> needs a blank line after it and a closing </div>');
      groups.forEach((node, i) => {
        assert.ok(codeBlocksFromHast(node), `group ${i + 1} must hold 2+ fenced blocks with different languages and nothing else`);
      });
    });
  }
});
