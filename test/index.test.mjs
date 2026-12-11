import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { apply } from '../index.js';

function makeHarness(translator) {
  const dir = mkdtempSync(join(tmpdir(), 'auto-i18n-test-'));
  process.env.DSH_HOME = dir;
  let handler = null;
  const cleanups = [];
  const ctx = {
    get(name) {
      if (name === 'translator') return translator;
      return null;
    },
    logger: { warn() {} },
    connection: {
      fetch: {
        register(route) {
          handler = route.fetch;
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
    async post(texts, options = {}) {
      const request = new Request('http://host/api/dsh-auto-i18n/translate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ texts, options }),
      });
      const response = await handler(request);
      return response.json();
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

test('translates, reports no failures, and persists the disk cache', async () => {
  const h = makeHarness(dictTranslator({ '保存': 'Save' }));
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.translations, ['Save']);
  assert.deepEqual(body.untranslated, []);
  for (const effect of h.cleanups) {
    const cleanup = effect();
    if (typeof cleanup === 'function') cleanup();
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  const raw = JSON.parse(readFileSync(join(h.dir, 'auto-i18n-cache-v2.json'), 'utf8'));
  assert.equal(raw['google:balanced:保存'], 'Save');
});

test('provider failure is reported in untranslated for client retry', async () => {
  const h = makeHarness(dictTranslator({}));
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.equal(body.ok, true);
  assert.deepEqual(body.translations, ['保存']);
  assert.deepEqual(body.untranslated, ['保存']);
});

test('cache hit avoids the provider on the second request', async () => {
  let calls = 0;
  const translator = {
    resolve(spec) {
      return spec;
    },
    async translate(spec) {
      calls += 1;
      return 'Save';
    },
  };
  const h = makeHarness(translator);
  await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  const body = await h.post(['保存'], { mode: 'google', quality: 'balanced' });
  assert.deepEqual(body.translations, ['Save']);
  assert.equal(calls, 1);
});
