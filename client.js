window.__ModuleLoader__.load({
  id: 'dsh-auto-i18n',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const PREFS_KEY = 'dsh-auto-i18n.prefs.v2';
    const CACHE_KEY = 'dsh-auto-i18n.cache.v2';
    const ENABLED_KEY = 'dsh-auto-i18n.enabled';
    const KEY_REF = 'GEMINI_API_KEY';
    const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
    const BASE_SKIP = [
      'script', 'style', 'noscript', 'textarea', 'svg', 'canvas', 'iframe',
      '[contenteditable=""]', '[contenteditable="true"]',
      '[data-auto-i18n-ui]', '[data-conversation-scroll]',
    ];
    const CODE_SKIP = [
      'code', 'pre', 'kbd', 'samp',
      '[class*="cm-editor"]', '[class*="monaco"]',
    ];
    const DEFAULTS = {
      enabled: true,
      mode: 'google',
      quality: 'balanced',
      geminiModel: 'gemini-flash-lite-latest',
      batchSize: 24,
      concurrency: 4,
      debounceMs: 140,
      useCache: true,
      translateAttributes: true,
      translateFrames: true,
      translateMarkdown: true,
      protectCode: true,
    };
    const FOREIGN = /[\u00c0-\u024f\u0370-\ud7ff\uf900-\ufdcf\ufdf0-\uffef]/u;
    const LETTER = /\p{L}/u;

    function readPrefs() {
      try {
        const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
        const next = { ...DEFAULTS };
        for (const key of Object.keys(DEFAULTS)) {
          if (raw && typeof raw[key] === typeof DEFAULTS[key]) next[key] = raw[key];
        }
        if (next.mode !== 'gemini') next.mode = 'google';
        if (!['fast', 'balanced', 'max'].includes(next.quality)) next.quality = 'balanced';
        next.batchSize = Math.min(64, Math.max(1, Number(next.batchSize) || 24));
        next.concurrency = Math.min(8, Math.max(1, Number(next.concurrency) || 4));
        next.debounceMs = Math.min(1000, Math.max(40, Number(next.debounceMs) || 140));
        return next;
      } catch {
        return { ...DEFAULTS };
      }
    }

    let prefs = readPrefs();
    try { localStorage.removeItem(ENABLED_KEY); } catch {}
    const listeners = new Set();

    function setPrefs(patch) {
      prefs = { ...prefs, ...patch };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
      for (const listener of listeners) listener();
    }

    function skipSelector() {
      return BASE_SKIP.concat(prefs.protectCode ? CODE_SKIP : []).join(',');
    }

    function needsTranslation(text) {
      if (typeof text !== 'string' || text.length === 0) return false;
      if (!FOREIGN.test(text)) return false;
      return LETTER.test(text);
    }

    function cacheKey(text) {
      return prefs.mode + ':' + prefs.quality + ':' + text;
    }

    function blockContext(node) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (!element) return '';
      const block = element.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, figcaption');
      const text = (block || element).textContent || '';
      return text.replace(/\s+/g, ' ').trim().slice(0, 600);
    }

    const memory = new Map();
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      if (raw && typeof raw === 'object') {
        for (const [key, value] of Object.entries(raw)) {
          if (typeof value === 'string') memory.set(key, value);
        }
      }
    } catch {}
    let cacheTimer = null;

    function saveCacheSoon() {
      if (cacheTimer) return;
      cacheTimer = setTimeout(() => {
        cacheTimer = null;
        try {
          const entries = [...memory.entries()].slice(-6000);
          localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
        } catch {}
      }, 700);
    }

    async function requestTranslations(keys, contexts) {
      const url = new URL('api/dsh-auto-i18n/translate', document.baseURI).href;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          texts: keys,
          contexts: contexts,
          options: {
            mode: prefs.mode,
            quality: prefs.quality,
            geminiModel: prefs.geminiModel,
            concurrency: prefs.concurrency,
          },
        }),
      });
      if (!response.ok) throw new Error('translate route returned ' + response.status);
      const data = await response.json();
      if (!data || data.ok !== true || !Array.isArray(data.translations)) {
        throw new Error('translate route returned an invalid payload');
      }
      return data.translations;
    }

    function createEngine(ctx) {
      const textRecords = new Map();
      const attrRecords = new Map();
      const pendingTexts = new Set();
      const pendingElements = new Set();
      const skipped = new Set();
      let flushTimer = null;
      let active = false;
      let disposed = false;
      let flushing = false;
      const frames = new WeakSet();
      const observers = new Set();
      let attached = new WeakSet();

      function skippedNode(node) {
        const element = node.nodeType === 1 ? node : node.parentElement;
        if (!element) return true;
        if (element.closest(skipSelector()) !== null) return true;
        if (!prefs.translateMarkdown && element.closest('[class*="markdown"]') !== null) return true;
        return false;
      }

      function queueText(node) {
        if (!active || !prefs.enabled || !node.isConnected) return;
        const value = node.nodeValue;
        if (value === null || !needsTranslation(value)) return;
        const record = textRecords.get(node);
        if (record !== undefined && value === record.translated) return;
        if (skippedNode(node)) return;
        pendingTexts.add(node);
      }

      function queueElement(element) {
        if (!active || !prefs.enabled || !prefs.translateAttributes || !element.isConnected) return;
        if (skippedNode(element)) return;
        for (const name of ATTRS) {
          const value = element.getAttribute(name);
          if (value !== null && needsTranslation(value)) {
            pendingElements.add(element);
            return;
          }
        }
      }

      function scan(root) {
        if (root.nodeType === 3) {
          queueText(root);
          return;
        }
        if (root.nodeType !== 1 && root.nodeType !== 9) return;
        const doc = root.nodeType === 9 ? root : root.ownerDocument;
        if (!doc) return;
        if (root.nodeType === 1) queueElement(root);
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let node = walker.nextNode();
        while (node !== null) {
          if (node.nodeType === 3) queueText(node);
          else queueElement(node);
          node = walker.nextNode();
        }
      }

      function attachDocument(doc) {
        if (disposed || !active || !prefs.enabled || !doc || attached.has(doc)) return;
        const root = doc.body || doc.documentElement;
        if (!root) return;
        attached.add(doc);
        const View = doc.defaultView;
        const Observer = View && View.MutationObserver ? View.MutationObserver : MutationObserver;
        const observer = new Observer(onMutations);
        observer.observe(root, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: prefs.translateAttributes,
          attributeFilter: ATTRS,
        });
        observers.add(observer);
        scan(root);
        discoverFrames(doc);
      }

      function discoverFrames(doc) {
        if (disposed || !active || !prefs.enabled || !prefs.translateFrames || !doc) return;
        let list;
        try { list = doc.querySelectorAll('iframe, frame'); } catch { return; }
        for (const frame of list) {
          if (frame.parentElement && frame.parentElement.closest(skipSelector())) continue;
          let target = null;
          try { target = frame.contentDocument; } catch { target = null; }
          if (target) attachDocument(target);
          if (frames.has(frame)) continue;
          frames.add(frame);
          frame.addEventListener('load', () => {
            let next = null;
            try { next = frame.contentDocument; } catch { next = null; }
            if (next) attachDocument(next);
          });
        }
      }

      function schedule() {
        if (flushTimer || flushing || !active) return;
        flushTimer = setTimeout(() => {
          flushTimer = null;
          void flush();
        }, prefs.debounceMs);
      }

      function applyText(node, translated) {
        const current = node.nodeValue;
        if (current === null) return;
        const lead = current.match(/^\s*/)[0];
        const trail = current.match(/\s*$/)[0];
        const next = lead + translated + trail;
        textRecords.set(node, { source: current, translated: next });
        node.nodeValue = next;
      }

      function applyAttr(element, name, translated) {
        const current = element.getAttribute(name);
        if (current === null) return;
        let record = attrRecords.get(element);
        if (!record) {
          record = {};
          attrRecords.set(element, record);
        }
        record[name] = { source: current, translated };
        element.setAttribute(name, translated);
      }

      async function flush() {
        if (!active || disposed || !prefs.enabled) return;
        if (flushing) { schedule(); return; }
        flushing = true;
        try { await flushOnce(); }
        finally {
          flushing = false;
          if (pendingTexts.size > 0 || pendingElements.size > 0) schedule();
        }
      }

      async function flushOnce() {
        const texts = [...pendingTexts];
        pendingTexts.clear();
        const elements = [...pendingElements];
        pendingElements.clear();
        const byKey = new Map();
        const contexts = new Map();
        for (const node of texts) {
          if (!node.isConnected) { textRecords.delete(node); continue; }
          const value = node.nodeValue;
          if (value === null || !needsTranslation(value) || skippedNode(node)) continue;
          const key = value.trim();
          if (key === '' || key.length > 4000) continue;
          const list = byKey.get(key);
          if (list) list.push(node);
          else byKey.set(key, [node]);
          if (!contexts.has(key)) contexts.set(key, blockContext(node));
        }
        const attrJobs = [];
        for (const element of elements) {
          if (!element.isConnected || skippedNode(element)) continue;
          for (const name of ATTRS) {
            const value = element.getAttribute(name);
            if (value === null || !needsTranslation(value)) continue;
            const key = value.trim();
            if (key === '' || key.length > 4000) continue;
            attrJobs.push({ element, name, key });
            if (!byKey.has(key)) byKey.set(key, []);
          }
        }
        const missing = [];
        for (const key of byKey.keys()) {
          const hit = prefs.useCache ? memory.get(cacheKey(key)) : undefined;
          if (hit !== undefined && hit !== key) {
            memory.set(cacheKey(key), hit);
          } else if (!skipped.has(key)) {
            missing.push(key);
          }
        }
        let learned = false;
        for (let index = 0; index < missing.length; index += prefs.batchSize) {
          const batch = missing.slice(index, index + prefs.batchSize);
          try {
            const values = await requestTranslations(batch, batch.map((key) => contexts.get(key) || ''));
            batch.forEach((key, offset) => {
              const value = values[offset];
              if (typeof value === 'string' && value !== '' && value !== key) {
                if (prefs.useCache) memory.set(cacheKey(key), value);
                learned = true;
              } else {
                skipped.add(key);
              }
            });
          } catch {
            for (const key of batch) skipped.add(key);
          }
        }
        if (learned) saveCacheSoon();
        if (skipped.size > 5000) skipped.clear();
        if (textRecords.size > 4000) {
          for (const node of textRecords.keys()) {
            if (!node.isConnected) textRecords.delete(node);
          }
        }
        if (disposed || !active || !prefs.enabled) return;
        for (const [key, nodes] of byKey) {
          const translated = prefs.useCache ? memory.get(cacheKey(key)) : undefined;
          if (translated === undefined || translated === key) continue;
          for (const node of nodes) {
            const value = node.nodeValue;
            if (value === null || value.trim() !== key) continue;
            applyText(node, translated);
          }
        }
        for (const job of attrJobs) {
          const translated = prefs.useCache ? memory.get(cacheKey(job.key)) : undefined;
          if (translated === undefined || translated === job.key) continue;
          if (job.element.getAttribute(job.name)?.trim() !== job.key) continue;
          applyAttr(job.element, job.name, translated);
        }
      }

      function onMutations(records) {
        if (!active || !prefs.enabled) return;
        let touched = false;
        const frameDocs = new Set();
        for (const record of records) {
          if (record.type === 'characterData') {
            const known = textRecords.get(record.target);
            const value = record.target.nodeValue;
            if (known !== undefined && value === known.translated) continue;
            queueText(record.target);
            touched = true;
          } else if (record.type === 'childList') {
            for (const node of record.addedNodes) {
              if (node.nodeType === 3) scan(node);
              else if (node.nodeType === 1) {
                if (node.matches('iframe, frame') || node.querySelector('iframe, frame')) {
                  const doc = node.ownerDocument;
                  if (doc) frameDocs.add(doc);
                }
                scan(node);
              }
            }
            touched = true;
          } else if (record.type === 'attributes' && record.attributeName !== null) {
            queueElement(record.target);
            touched = true;
          }
        }
        for (const doc of frameDocs) discoverFrames(doc);
        if (touched) schedule();
      }

      function start() {
        if (disposed || active) return;
        if (!document.body) { setTimeout(start, 100); return; }
        active = true;
        attached = new WeakSet();
        if (prefs.enabled) { attachDocument(document); schedule(); }
      }

      function stop() {
        active = false;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = null;
        for (const observer of observers) observer.disconnect();
        observers.clear();
        attached = new WeakSet();
        for (const [node, record] of textRecords) {
          if (node.isConnected && node.nodeValue === record.translated) node.nodeValue = record.source;
        }
        textRecords.clear();
        for (const [element, record] of attrRecords) {
          if (!element.isConnected) continue;
          for (const name of Object.keys(record)) {
            const value = record[name];
            if (element.getAttribute(name) === value.translated) element.setAttribute(name, value.source);
          }
        }
        attrRecords.clear();
        pendingTexts.clear();
        pendingElements.clear();
      }

      return {
        start,
        stop,
        dispose() { stop(); disposed = true; },
        refresh() {
          if (!prefs.enabled) { stop(); return; }
          if (!active) { start(); return; }
          for (const observer of observers) observer.disconnect();
          observers.clear();
          attached = new WeakSet();
          attachDocument(document);
          schedule();
        },
      };
    }

    let engine = null;

    const api = {
      getPrefs: () => prefs,
      setPrefs,
      async describeKey() {
        const remote = api.remote;
        if (!remote || !remote.credentials) return undefined;
        try {
          const response = await remote.credentials.describe([KEY_REF]);
          return response.ok ? response.value?.[KEY_REF] : undefined;
        } catch { return undefined; }
      },
      async saveKey(value) {
        const remote = api.remote;
        if (!remote || !remote.credentials) return 'Credential service unavailable';
        try {
          const response = await remote.credentials.set(KEY_REF, value);
          return response.ok ? null : response.error?.message || 'Key was refused';
        } catch (error) { return error?.message || 'Key was refused'; }
      },
      async removeKey() {
        const remote = api.remote;
        if (!remote || !remote.credentials) return 'Credential service unavailable';
        try {
          const response = await remote.credentials.unset(KEY_REF);
          return response.ok ? null : response.error?.message || 'Key was not removed';
        } catch (error) { return error?.message || 'Key was not removed'; }
      },
      remote: null,
    };

    function Section() {
      const [state, setState] = React.useState(() => ({ ...prefs }));
      const [keyInfo, setKeyInfo] = React.useState(null);
      const [draftKey, setDraftKey] = React.useState('');
      const [message, setMessage] = React.useState('');

      React.useEffect(() => {
        const listener = () => setState({ ...prefs });
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      }, []);

      React.useEffect(() => {
        let live = true;
        void api.describeKey().then((info) => { if (live) setKeyInfo(info || null); });
        return () => { live = false; };
      }, []);

      const update = (patch) => {
        setPrefs(patch);
        setState({ ...prefs });
        engine?.refresh();
      };

      const row = (label, help, control) => h('div', {
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '24px', padding: '14px 0', borderBottom: '0.5px solid var(--dsw-alias-border-l2)' },
      }, h('div', { style: { minWidth: 0 } },
        h('div', { style: { fontSize: '14px', lineHeight: '20px' } }, label),
        help ? h('div', { style: { color: 'var(--dsw-alias-label-secondary)', marginTop: '4px', fontSize: '12px', lineHeight: '18px' } }, help) : null,
      ), control);

      const select = (value, options, onChange) => h('select', {
        value,
        onChange: (event) => onChange(event.target.value),
        style: { background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-text-primary)', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 8px', fontSize: '13px' },
      }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label)));

      const toggle = (value, onChange, labelText) => h('button', {
        type: 'button', role: 'switch', 'aria-checked': !!value, 'aria-label': labelText,
        onClick: () => onChange(!value),
        style: { position: 'relative', width: '36px', height: '20px', flex: 'none', padding: 0, border: 'none', borderRadius: '999px', cursor: 'pointer', background: value ? 'var(--dsw-alias-button-primary-fill)' : 'var(--dsw-alias-bg-layer-3)', transition: 'background 150ms' },
      }, h('span', { style: { position: 'absolute', top: '2px', left: value ? '18px' : '2px', width: '16px', height: '16px', borderRadius: '50%', background: 'var(--dsw-alias-switch-thumb, #fff)', transition: 'left 150ms' } }));

      const input = (value, onChange, type, placeholder) => h('input', {
        type: type || 'text', value, placeholder: placeholder || '',
        onChange: (event) => onChange(event.target.value),
        style: { width: '220px', background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-text-primary)', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 8px', fontSize: '13px' },
      });

      const button = (labelText, onClick, disabled) => h('button', {
        type: 'button', onClick, disabled: !!disabled,
        style: { background: 'var(--dsw-alias-bg-layer-3)', color: 'var(--dsw-alias-text-primary)', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 10px', fontSize: '13px', cursor: 'pointer', marginLeft: '8px' },
      }, labelText);

      return h('section', { 'data-auto-i18n-ui': '', style: { maxWidth: '760px' } },
        h('h2', { style: { fontSize: '18px', margin: '0 0 8px' } }, 'Auto translate'),
        h('p', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '13px', lineHeight: '20px', margin: '0 0 16px' } }, 'Translates foreign interface text into English. The built in Google route needs no key. Add a Google AI Studio key to enable Gemini quality editing.'),
        row('Enabled', 'Turns translation on or off. Off restores the original text.', toggle(state.enabled, (v) => update({ enabled: v }), 'Enabled')),
        row('Translation engine', 'Google uses the built in keyless route. Gemini needs a saved API key.', select(state.mode, [{ value: 'google', label: 'Google' }, { value: 'gemini', label: 'Google plus Gemini' }], (v) => update({ mode: v }))),
        row('Quality', 'Balanced reviews longer strings. Max reviews every string. Fast skips the Google draft.', select(state.quality, [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'max', label: 'Max' }], (v) => update({ quality: v }))),
        row('Gemini model', 'Used only when a key is saved.', input(state.geminiModel, (v) => update({ geminiModel: v }))),
        h('div', { style: { padding: '14px 0', borderBottom: '0.5px solid var(--dsw-alias-border-l2)' } },
          h('div', { style: { fontSize: '14px', lineHeight: '20px' } }, 'Google AI Studio key'),
          h('div', { style: { color: 'var(--dsw-alias-label-secondary)', margin: '4px 0 8px', fontSize: '12px', lineHeight: '18px' } }, 'Stored in the DSH credential store. Never shown again after saving. Status: ' + (keyInfo?.configured ? 'configured' : 'not configured')),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            input(draftKey, setDraftKey, 'password', 'Paste a Gemini API key'),
            button('Save key', async () => {
              const value = draftKey.trim();
              if (value === '') { setMessage('Enter a key first.'); return; }
              const error = await api.saveKey(value);
              setDraftKey('');
              setMessage(error || 'Key saved.');
              setKeyInfo(await api.describeKey());
            }, draftKey.trim() === ''),
            button('Remove key', async () => {
              const error = await api.removeKey();
              setMessage(error || 'Key removed.');
              setKeyInfo(await api.describeKey());
            }, !keyInfo?.configured),
          ),
          message ? h('div', { role: 'status', style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', marginTop: '8px' } }, message) : null,
        ),
        row('Batch size', 'Strings sent per request. Lower it if a route refuses large batches.', input(String(state.batchSize), (v) => update({ batchSize: Number(v) }), 'number')),
        row('Concurrency', 'Parallel translation workers. Values above 4 can trigger rate limits.', input(String(state.concurrency), (v) => update({ concurrency: Number(v) }), 'number')),
        row('Debounce', 'Milliseconds to wait before translating new text.', input(String(state.debounceMs), (v) => update({ debounceMs: Number(v) }), 'number')),
        row('Local cache', 'Keeps translations on disk and in this browser.', toggle(state.useCache, (v) => update({ useCache: v }), 'Local cache')),
        row('Attributes', 'Translates titles, placeholders, aria labels, and alt text.', toggle(state.translateAttributes, (v) => update({ translateAttributes: v }), 'Attributes')),
        row('Frames', 'Translates same origin iframe documents.', toggle(state.translateFrames, (v) => update({ translateFrames: v }), 'Frames')),
        row('Translate Markdown', 'Translates prose in plugin detail documents and other Markdown views.', toggle(state.translateMarkdown, (v) => update({ translateMarkdown: v }), 'Translate Markdown')),
        row('Protect code and Markdown', 'Skips code fences, inline code, and editors.', toggle(state.protectCode, (v) => update({ protectCode: v }), 'Protect code and Markdown')),
      );
    }

    return {
      name: 'auto-i18n',
      inject: ['slots', 'remote', 'remote.credentials'],
      apply(ctx) {
        api.remote = ctx.remote;
        engine = createEngine(ctx);
        ctx.effect(() => {
          engine.start();
          const listener = () => engine.refresh();
          listeners.add(listener);
          return () => { listeners.delete(listener); engine.dispose(); };
        }, 'auto-i18n: dom engine');
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'auto-translate',
          order: 25,
          label: 'Auto translate',
        }, Section));
      },
    };
  },
});
