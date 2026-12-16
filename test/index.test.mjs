import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { apply } from '../index.js';

function makeHarness(translator, options = {}) {
  const dir = options.dir || mkdtempSync(join(tmpdir(), 'auto-i18n-test-'));
  process.env.DSH_HOME = dir;
  if (options.petHelper) {
    process.env.DSH_PROFILE = 'desktop';
    for (const pkg of ['dsh-pet', 'other-plugin']) {
      const helperDir = join(dir, 'profiles', 'desktop', 'node_modules', pkg, 'runtime', 'electron-helper');
      mkdirSync(helperDir, { recursive: true });
      const indexPath = join(helperDir, 'index.html');
      if (!existsSync(indexPath)) {
        writeFileSync(indexPath, '<!doctype html><html><body><script src="./shared-core.js"></script></body></html>');
      }
    }
  }
  const handlers = {};
  const cleanups = [];
  const ctx = {
    get(name) {
      if (name === 'translator') return translator;
      if (name === 'credentials') return options.credentials ?? null;
      return null;
    },
    logger: { warn() {} },
    connection: {
      fetch: {
        register(route) {
          handlers[route.path] = route.fetch;
          return () => {};
        },
      },
    },
    effect(fn) {
      cleanups.push(fn);
    },
  };
  apply(ctx);
  return {
    dir,
    cleanups,
    async post(texts, postOptions = {}) {
      const { contexts, ...rest } = postOptions;
      const request = new Request('http://host/api/dsh-auto-i18n/translate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ texts, options: rest, contexts }),
      });
      const response = await handlers['/api/dsh-auto-i18n/translate'](request);
      return response.json();
    },
    async postClear() {
      const request = new Request('http://host/api/dsh-auto-i18n/cache/clear', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const response = await handlers['/api/dsh-auto-i18n/cache/clear'](request);
      return response.json();
    },
    async flushCleanups() {
      for (const effect of cleanups) {
        const cleanup = effect();
        if (typeof cleanup === 'function') cleanup();
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
  };
}

const dictTranslator = (dict) => ({
  resolve(spec) {
    return spec;
  },
  async translate(spec) {
    if (!(spec.text in dict)) throw new Error('provider failed');
    return dict[spec.text];
  },
});

const countingTranslator = (fn) => {
  const state = { calls: 0 };
  const translator = {
    resolve(spec) {
      return spec;
    },
    async translate(spec) {
      state.calls += 1;
      return fn(spec.text);
    },
  };
  return { translator, state };
};

const keyCredentials = {
  async resolve() {
    return { value: 'test-key' };
  },
};

function geminiStub(mapper, counter) {
  return async (url, init) => {
    if (counter) counter.calls += 1;
    const body = JSON.parse(init.body);
    const payload = JSON.parse(body.contents[0].parts[0].text);
    const out = payload.map((item) => ({ i: item.i, translation: mapper(item) }));
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
}

test('translates, reports no failures, and persists the tiered disk cache', async () => {
  const h = makeHarness(dictTranslator({ '保存': 'Save' }));
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.translations, ['Save']);
  assert.deepEqual(body.tiers, [1]);
  assert.deepEqual(body.untranslated, []);
  await h.flushCleanups();
  const raw = JSON.parse(readFileSync(join(h.dir, 'auto-i18n-cache-v3.json'), 'utf8'));
  assert.equal(raw['保存'].t, 'Save');
  assert.equal(raw['保存'].q, 1);
  assert.ok(raw['保存'].at > 0);
});

test('provider failure is reported in untranslated for client retry', async () => {
  const h = makeHarness(dictTranslator({}));
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.translations, ['保存']);
  assert.deepEqual(body.untranslated, ['保存']);
});

test('client factory id matches the scoped package name', async () => {
  const { readFileSync: read } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const client = read(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8');
  assert.ok(client.includes("id: '@x01jin/dsh-auto-i18n'"));
  assert.ok(client.includes("name: 'settings.section.icon'"));
  assert.ok(client.includes('dsh-auto-i18n.cache.v3'));
  assert.ok(client.includes('attachShadow'));
  assert.ok(client.includes('attachTree(root)'));
  assert.ok(!client.includes("options.mode !== 'closed'"));
  assert.ok(client.includes("'measureText'"));
  assert.ok(client.includes('nearViewport'));
  assert.ok(client.includes('viewKeys'));
  assert.ok(client.includes('--dsw-alias-label-primary'));
  assert.ok(client.includes('--dsw-alias-brand-primary'));
  assert.ok(client.includes('--dsw-alias-bg-layer-2'));
  const manifest = JSON.parse(read(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  assert.equal(manifest.engines.dsh, '^0.2.2-rc.5 || ^0.3.0-rc.2');
  assert.equal(manifest.dsh.engines.dsh, '^0.2.2-rc.5 || ^0.3.0-rc.2');
  assert.ok(manifest.peerDependencies.react.includes('^19.3.1'));
  assert.equal(manifest.dsh.compatibility.dshReleases['0.3.0-rc.2'], 'compatible');
  assert.ok(client.includes('api/dsh-auto-i18n/cache/clear'));
});

test('gemini network failure falls back to the google draft', async () => {
  const h = makeHarness(dictTranslator({ '保存': 'Save draft' }), { credentials: keyCredentials });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('network down');
  };
  try {
    const body = await h.post(['保存'], { mode: 'gemini', quality: 'max', geminiModel: 'gemini-flash-lite-latest' });
    assert.equal(body.ok, true);
    assert.deepEqual(body.translations, ['Save draft']);
    assert.deepEqual(body.tiers, [1]);
    assert.deepEqual(body.untranslated, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('cache hit avoids the provider on the second request', async () => {
  const { translator, state } = countingTranslator(() => 'Save');
  const h = makeHarness(translator);
  await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.deepEqual(body.translations, ['Save']);
  assert.equal(state.calls, 1);
});

test('tier upgrade reuses the stored draft and never re-calls google', async () => {
  const { translator, state } = countingTranslator(() => 'Save');
  const h = makeHarness(translator, { credentials: keyCredentials });
  const gemini = { calls: 0 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub(() => 'Save better', gemini);
  try {
    const first = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
    assert.deepEqual(first.tiers, [1]);
    assert.equal(state.calls, 1);
    const balanced = await h.post(['保存'], { mode: 'gemini', quality: 'balanced' });
    assert.deepEqual(balanced.translations, ['Save']);
    assert.deepEqual(balanced.tiers, [1]);
    assert.equal(gemini.calls, 0);
    const max = await h.post(['保存'], { mode: 'gemini', quality: 'max' });
    assert.deepEqual(max.translations, ['Save better']);
    assert.deepEqual(max.tiers, [2]);
    assert.equal(state.calls, 1);
    assert.equal(gemini.calls, 1);
    const again = await h.post(['保存'], { mode: 'gemini', quality: 'max' });
    assert.deepEqual(again.translations, ['Save better']);
    assert.equal(gemini.calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('placeholder loss rejects the gemini output and keeps the draft', async () => {
  const h = makeHarness(dictTranslator({ '打开 {name} 页面': 'Open {name} page' }), { credentials: keyCredentials });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub(() => 'Open the page');
  try {
    const body = await h.post(['打开 {name} 页面'], { mode: 'gemini', quality: 'max' });
    assert.deepEqual(body.translations, ['Open {name} page']);
    assert.deepEqual(body.tiers, [1]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fast mode translates through gemini directly without a google call', async () => {
  const { translator, state } = countingTranslator(() => 'GOOGLE DRAFT');
  const h = makeHarness(translator, { credentials: keyCredentials });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub(() => 'DIRECT');
  try {
    const body = await h.post(['保存'], { mode: 'gemini', quality: 'fast' });
    assert.deepEqual(body.translations, ['DIRECT']);
    assert.deepEqual(body.tiers, [2]);
    assert.equal(state.calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('one batched gemini call reviews many strings', async () => {
  const h = makeHarness(dictTranslator({ '保存': 'Save', '删除': 'Delete' }), { credentials: keyCredentials });
  const gemini = { calls: 0 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub((item) => (item.source === '保存' ? 'Save!' : 'Delete!'), gemini);
  try {
    const body = await h.post(['保存', '删除'], { mode: 'gemini', quality: 'max' });
    assert.deepEqual(body.translations, ['Save!', 'Delete!']);
    assert.deepEqual(body.tiers, [2, 2]);
    assert.equal(gemini.calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('balanced review fires for a short fragment inside a long block', async () => {
  const h = makeHarness(dictTranslator({ '保存': 'Save' }), { credentials: keyCredentials });
  const gemini = { calls: 0 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub(() => 'Save (reviewed)', gemini);
  try {
    const context = '这是一个用于测试上下文的很长中文句子，其中包含保存这个词以及其他很多汉字内容说明。'.repeat(2);
    const body = await h.post(['保存'], { mode: 'gemini', quality: 'balanced', contexts: [context] });
    assert.deepEqual(body.translations, ['Save (reviewed)']);
    assert.deepEqual(body.tiers, [2]);
    assert.equal(gemini.calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('legacy v2 cache serves without calls and refreshes on request', async () => {
  const first = countingTranslator(() => 'Save new');
  const h1 = makeHarness(first.translator);
  writeFileSync(
    join(h1.dir, 'auto-i18n-cache-v2.json'),
    JSON.stringify({ 'google:balanced:保存': 'Save old' }),
  );
  const served = await h1.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.deepEqual(served.translations, ['Save old']);
  assert.equal(first.state.calls, 0);

  const second = countingTranslator(() => 'Save new');
  const h2 = makeHarness(second.translator);
  writeFileSync(
    join(h2.dir, 'auto-i18n-cache-v2.json'),
    JSON.stringify({ 'google:balanced:保存': 'Save old' }),
  );
  const refreshed = await h2.post(['保存'], { mode: 'google', quality: 'balanced', refreshStale: true });
  assert.deepEqual(refreshed.translations, ['Save new']);
  assert.deepEqual(refreshed.tiers, [1]);
  assert.equal(second.state.calls, 1);
});

test('long text is segmented and fully translated', async () => {
  const long = '保存。'.repeat(1500);
  const h = makeHarness({
    resolve(spec) {
      return spec;
    },
    async translate(spec) {
      return spec.text.split('保存').join('Save');
    },
  });
  const body = await h.post([long], { mode: 'google', quality: 'balanced' });
  assert.deepEqual(body.translations, ['Save。'.repeat(1500)]);
  assert.deepEqual(body.untranslated, []);
});

test('clear route empties the cache so the next request re-translates', async () => {
  const { translator, state } = countingTranslator(() => 'Save');
  const h = makeHarness(translator);
  await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(state.calls, 1);
  const cleared = await h.postClear();
  assert.equal(cleared.ok, true);
  await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(state.calls, 2);
});

test('saved draft carries its context into a later AI refinement', async () => {
  const { translator, state } = countingTranslator(() => 'Save');
  const h = makeHarness(translator, { credentials: keyCredentials });
  const gemini = { calls: 0 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = geminiStub(() => 'Save (reviewed)', gemini);
  try {
    const context = '这是一个用于测试上下文的很长中文句子，其中包含保存这个词以及其他很多汉字内容说明。'.repeat(2);
    const draft = await h.post(['保存'], { mode: 'google', quality: 'balanced', contexts: [context] });
    assert.deepEqual(draft.translations, ['Save']);
    assert.deepEqual(draft.tiers, [1]);
    // No context is sent this time: the stored context alone must trigger
    // and feed the balanced review, with no second Google call.
    const refined = await h.post(['保存'], { mode: 'gemini', quality: 'balanced' });
    assert.deepEqual(refined.translations, ['Save (reviewed)']);
    assert.deepEqual(refined.tiers, [2]);
    assert.equal(state.calls, 1);
    assert.equal(gemini.calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  await h.flushCleanups();
  const raw = JSON.parse(readFileSync(join(h.dir, 'auto-i18n-cache-v3.json'), 'utf8'));
  assert.ok(raw['保存'].c.includes('保存'));
  assert.ok(raw['保存'].c.length >= 60);
});

test('helper shim installs for every helper-template plugin and learns from the cache', async () => {
  const { translator } = countingTranslator(() => 'Save');
  const h1 = makeHarness(translator, { petHelper: true });
  const dirs = ['dsh-pet', 'other-plugin'].map(
    (pkg) => join(h1.dir, 'profiles', 'desktop', 'node_modules', pkg, 'runtime', 'electron-helper'),
  );
  for (const helperDir of dirs) {
    const shim = readFileSync(join(helperDir, 'auto-i18n-shim.js'), 'utf8');
    assert.ok(shim.includes('View balance'));
    assert.ok(shim.includes('dsh-auto-i18n helper shim'));
    const html = readFileSync(join(helperDir, 'index.html'), 'utf8');
    assert.equal(html.split('auto-i18n-shim.js').length - 1, 1);
    assert.ok(html.includes('./shared-core.js'));
  }
  await h1.post(['保存'], { mode: 'google', quality: 'balanced' });
  await h1.flushCleanups();
  const learned = readFileSync(join(dirs[1], 'auto-i18n-shim.js'), 'utf8');
  assert.ok(learned.includes('"保存":"Save"'));
  makeHarness(translator, { dir: h1.dir, petHelper: true });
  const html2 = readFileSync(join(dirs[0], 'index.html'), 'utf8');
  assert.equal(html2.split('auto-i18n-shim.js').length - 1, 1);
});

test('useCache false bypasses stored entries on every request', async () => {
  const { translator, state } = countingTranslator(() => 'Save');
  const h = makeHarness(translator);
  const first = await h.post(['保存'], { mode: 'google', quality: 'balanced', useCache: false });
  const second = await h.post(['保存'], { mode: 'google', quality: 'balanced', useCache: false });
  assert.deepEqual(first.translations, ['Save']);
  assert.deepEqual(second.translations, ['Save']);
  assert.equal(state.calls, 2);
});
