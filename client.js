window.__ModuleLoader__.load({
  id: '@x01jin/dsh-auto-i18n',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const PREFS_KEY = 'dsh-auto-i18n.prefs.v2';
    const CACHE_KEY = 'dsh-auto-i18n.cache.v3';
    const LEGACY_CACHE_KEY = 'dsh-auto-i18n.cache.v2';
    const TIER1_TTL_MS = 30 * 24 * 60 * 60 * 1000;
    const TIER2_TTL_MS = 90 * 24 * 60 * 60 * 1000;
    const ENABLED_KEY = 'dsh-auto-i18n.enabled';
    const KEY_REF = 'GEMINI_API_KEY';
    const ATTRS = ['placeholder', 'title', 'aria-label', 'aria-description', 'alt', 'label'];
    // The client platform stays "web": the host loader only accepts that value,
    // and the Desktop app runs this same client shell in its window.
    const BASE_SKIP = [
      'script', 'style', 'noscript', 'textarea', 'iframe',
      '[contenteditable=""]', '[contenteditable="true"]',
      '[data-auto-i18n-ui]', '[data-conversation-scroll]',
    ];
    const CANVAS_SKIP = ['[class*="xterm"]', '[class*="monaco"]'];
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
      translateSvg: true,
      translateCanvas: false,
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
      if (!LETTER.test(text)) return false;
      const trimmed = text.trim();
      // A bare URL or address shown as text is data, not prose.
      if (/^\S+@\S+\.\S+$/.test(trimmed)) return false;
      if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(trimmed)) return false;
      return true;
    }

    // One entry per source string. The stored tier says how good it is:
    // 1 = machine draft, 2 = AI reviewed or direct. The host applies the
    // same rules, so this mirror only decides what to queue locally.
    function cacheKey(text) {
      return text;
    }

    function requiredTierFor(key, context) {
      if (prefs.mode !== 'gemini') return 1;
      if (prefs.quality === 'fast' || prefs.quality === 'max') return 2;
      if (key.length >= 24) return 2;
      return typeof context === 'string' && context !== key
        && context.length >= Math.max(60, key.length * 3) ? 2 : 1;
    }

    function isStaleEntry(entry, now = Date.now()) {
      if (!entry || !Number.isFinite(entry.at) || entry.at <= 0) return true;
      return now - entry.at > (entry.q >= 2 ? TIER2_TTL_MS : TIER1_TTL_MS);
    }

    function blockContext(node) {
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (!element) return '';
      const block = element.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, figcaption');
      const text = (block || element).textContent || '';
      return text.replace(/\s+/g, ' ').trim().slice(0, 600);
    }

    const memory = new Map();

    function putEntry(key, value, tier, at, context) {
      if (typeof value !== 'string' || value === '' || value === key) return false;
      const q = tier >= 2 ? 2 : 1;
      const when = Number.isFinite(at) && at > 0 ? at : 0;
      const incoming = typeof context === 'string' && context !== '' ? context.slice(0, 600) : '';
      const existing = memory.get(key);
      if (existing && (existing.q > q || (existing.q === q && existing.at >= when))) {
        if (!existing.c && incoming) {
          existing.c = incoming;
          return true;
        }
        return false;
      }
      memory.delete(key);
      memory.set(key, { t: value, q, at: when, c: incoming || (existing && existing.c) || '' });
      return true;
    }

    function loadCacheStore(rawKey, legacy) {
      try {
        const raw = JSON.parse(localStorage.getItem(rawKey) || '{}');
        if (!raw || typeof raw !== 'object') return 0;
        let count = 0;
        for (const [key, value] of Object.entries(raw)) {
          const before = memory.has(key);
          if (legacy) {
            const match = /^(google|gemini):(fast|balanced|max)(@[^:]*)?:([\s\S]*)$/.exec(key);
            if (!match) continue;
            const text = match[4];
            const tier = match[1] === 'gemini'
              && (match[2] === 'fast' || match[2] === 'max' || (match[2] === 'balanced' && text.length >= 24))
              ? 2 : 1;
            putEntry(text, value, tier, 0);
            if (!before && memory.has(text)) count += 1;
          } else if (typeof value === 'string') {
            putEntry(key, value, 1, 0);
            if (!before && memory.has(key)) count += 1;
          } else if (value && typeof value === 'object') {
            putEntry(key, value.t, value.q >= 2 ? 2 : 1, value.at, value.c);
            if (!before && memory.has(key)) count += 1;
          }
        }
        return count;
      } catch {
        return 0;
      }
    }

    if (loadCacheStore(CACHE_KEY, false) === 0) loadCacheStore(LEGACY_CACHE_KEY, true);
    let cacheTimer = null;

    function saveCacheSoon() {
      if (cacheTimer) return;
      cacheTimer = setTimeout(() => {
        cacheTimer = null;
        let entries = [...memory.entries()];
        // Always persist. On quota errors drop the oldest half and retry
        // until the write fits or nothing remains.
        while (entries.length > 0) {
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
            try { localStorage.removeItem(LEGACY_CACHE_KEY); } catch {}
            return;
          } catch {
            entries = entries.slice(Math.ceil(entries.length / 2));
          }
        }
        try { localStorage.removeItem(CACHE_KEY); } catch {}
      }, 700);
    }

    async function requestTranslations(keys, contexts, opts = {}) {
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
            useCache: prefs.useCache,
            refreshStale: opts.refreshStale === true,
          },
        }),
      });
      if (!response.ok) throw new Error('translate route returned ' + response.status);
      const data = await response.json();
      if (!data || data.ok !== true || !Array.isArray(data.translations)) {
        throw new Error('translate route returned an invalid payload');
      }
      const failed = new Set(Array.isArray(data.untranslated)
        ? data.untranslated.filter((value) => typeof value === 'string')
        : []);
      const tiers = Array.isArray(data.tiers) ? data.tiers : [];
      return { translations: data.translations, untranslated: failed, tiers };
    }

    function createEngine(ctx) {
      const textRecords = new Map();
      const attrRecords = new Map();
      const pendingTexts = new Set();
      const pendingElements = new Set();
      const pendingStrings = new Set();
      const skipped = new Set();
      const attempts = new Map();
      const retryAt = new Map();
      const canvasAllowedCache = new WeakMap();
      const canvasPatches = [];
      const shadowPatches = [];
      let flushTimer = null;
      let retryTimer = null;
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
        if (!prefs.translateSvg && element.closest('svg') !== null) return true;
        return false;
      }

      // Viewport proximity for flush ordering. The margin prefetches text
      // just outside the viewport so scrolling rarely waits on translation.
      function nearViewport(element) {
        try {
          const view = (element.ownerDocument && element.ownerDocument.defaultView) || window;
          const rect = element.getBoundingClientRect();
          const margin = 600;
          return rect.bottom >= -margin && rect.top <= view.innerHeight + margin
            && rect.right >= -margin && rect.left <= view.innerWidth + margin;
        } catch {
          return false;
        }
      }

      function captionValue(element) {
        if (!element || element.localName !== 'input') return null;
        const type = (element.getAttribute('type') || '').toLowerCase();
        return type === 'submit' || type === 'button' || type === 'reset' ? element.value : null;
      }

      function attrValue(element, name) {
        return name === 'value' ? captionValue(element) : element.getAttribute(name);
      }

      function attrNames(element) {
        return captionValue(element) !== null ? ATTRS.concat('value') : ATTRS;
      }

      function entryOf(key) {
        if (!prefs.useCache) return undefined;
        return memory.get(cacheKey(key));
      }

      function cached(key) {
        const entry = entryOf(key);
        if (!entry) return undefined;
        // Delete first so the touch actually moves the entry to the newest
        // position; Map.set alone keeps the original insertion order.
        memory.delete(cacheKey(key));
        memory.set(cacheKey(key), entry);
        return entry.t;
      }

      function queueText(node) {
        if (!active || !prefs.enabled || !node.isConnected) return;
        const value = node.nodeValue;
        if (value === null || !needsTranslation(value)) return;
        const record = textRecords.get(node);
        if (record !== undefined && value === record.translated) return;
        if (skippedNode(node)) return;
        // Cached strings reapply in the same mutation turn, before the next
        // paint, so a rerender cannot flash the source text back.
        const key = value.trim();
        const entry = key !== '' ? entryOf(key) : undefined;
        if (entry && entry.t && entry.t !== key) {
          applyText(node, entry.t);
          if (entry.q >= requiredTierFor(key, blockContext(node)) && !isStaleEntry(entry)) return;
          // Lower tier or stale: the cached text shows now, and the flush
          // below queues an upgrade that replaces it in place.
        }
        pendingTexts.add(node);
      }

      function queueElement(element) {
        if (!active || !prefs.enabled || !prefs.translateAttributes || !element.isConnected) return;
        // An iframe element's own attributes (such as its title) live in
        // this document even when the frame is cross-origin and its
        // contents are unreachable, so judge skip rules by the parent chain.
        const probe = element.localName === 'iframe' || element.localName === 'frame'
          ? element.parentElement
          : element;
        if (!probe || skippedNode(probe)) return;
        let pending = false;
        for (const name of attrNames(element)) {
          const value = attrValue(element, name);
          if (value === null || !needsTranslation(value)) continue;
          const record = attrRecords.get(element)?.[name];
          if (record !== undefined && value === record.translated) continue;
          const key = value.trim();
          const entry = key !== '' ? entryOf(key) : undefined;
          if (entry && entry.t && entry.t !== key) {
            applyAttr(element, name, entry.t);
            if (entry.q < requiredTierFor(key, entry.c || '') || isStaleEntry(entry)) pending = true;
          } else pending = true;
        }
        if (pending) pendingElements.add(element);
      }

      function scan(root) {
        if (root.nodeType === 3) {
          queueText(root);
          return;
        }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        const doc = root.nodeType === 9 ? root : root.ownerDocument || root.host?.ownerDocument;
        if (!doc) return;
        if (root.nodeType === 1) {
          queueElement(root);
          attachShadow(root);
          if (root.matches && root.matches('iframe, frame')) attachFrame(root);
        }
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let node = walker.nextNode();
        while (node !== null) {
          if (node.nodeType === 3) queueText(node);
          else {
            queueElement(node);
            attachShadow(node);
            if (node.matches('iframe, frame')) attachFrame(node);
          }
          node = walker.nextNode();
        }
      }

      function attachShadow(element) {
        let root = null;
        try { root = element.shadowRoot; } catch { root = null; }
        if (root) attachTree(root);
      }

      function attachFrame(frame) {
        if (!prefs.translateFrames) return;
        let target = null;
        try { target = frame.contentDocument; } catch { target = null; }
        if (target) attachTree(target);
        if (frames.has(frame)) return;
        frames.add(frame);
        frame.addEventListener('load', () => {
          let next = null;
          try { next = frame.contentDocument; } catch { next = null; }
          if (next) attachTree(next);
        });
      }

      function attachTree(root) {
        if (disposed || !active || !prefs.enabled || !root || attached.has(root)) return;
        attached.add(root);
        const doc = root.nodeType === 9 ? root : root.ownerDocument || root.host?.ownerDocument;
        const View = doc?.defaultView;
        if (doc) { patchCanvas(View); patchAttachShadow(View); }
        const Observer = View && View.MutationObserver ? View.MutationObserver : MutationObserver;
        const observer = new Observer(onMutations);
        const target = root.nodeType === 9 ? doc.documentElement || doc.body : root;
        if (!target) return;
        // Always watch attributes: frame src changes need discovery even when
        // attribute translation itself is off. queueElement gates the rest.
        observer.observe(target, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ATTRS.concat(['value', 'src']),
        });
        observers.add(observer);
        scan(target);
        discoverFrames(root);
      }

      // Backwards compatible name used by onMutations and start.
      function attachDocument(doc) {
        if (doc) attachTree(doc);
      }

      function discoverFrames(root) {
        if (!prefs.translateFrames) return;
        let list;
        try { list = root.querySelectorAll('iframe, frame'); } catch { return; }
        for (const frame of list) attachFrame(frame);
      }

      function schedule() {
        if (flushTimer || flushing || !active) return;
        flushTimer = setTimeout(() => {
          flushTimer = null;
          void flush();
        }, prefs.debounceMs);
      }

      function scheduleRetry() {
        if (retryTimer || disposed) return;
        let earliest = Infinity;
        for (const at of retryAt.values()) earliest = Math.min(earliest, at);
        if (!Number.isFinite(earliest)) return;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (pendingTexts.size > 0 || pendingElements.size > 0 || pendingStrings.size > 0) schedule();
          else scheduleRetry();
        }, Math.max(50, earliest - Date.now()));
      }

      function deferKey(key) {
        const count = (attempts.get(key) || 0) + 1;
        attempts.set(key, count);
        // Span roughly a minute so a host side rate limit block can clear.
        const delays = [2000, 6000, 15000, 40000, 90000, 180000];
        if (count > delays.length) {
          attempts.delete(key);
          retryAt.delete(key);
          skipped.add(key);
          return false;
        }
        retryAt.set(key, Date.now() + delays[count - 1]);
        return true;
      }

      function canvasString(text, canvas) {
        if (!active || disposed || !prefs.enabled || !prefs.translateCanvas) return text;
        if (typeof text !== 'string' || !needsTranslation(text)) return text;
        let verdict = canvasAllowedCache.get(canvas);
        if (!verdict || verdict.protect !== prefs.protectCode) {
          let allowed = true;
          try {
            if (canvas.closest('[data-auto-i18n-ui]')) allowed = false;
            else if (canvas.closest(CANVAS_SKIP.join(','))) allowed = false;
            else if (prefs.protectCode && canvas.closest(CODE_SKIP.join(','))) allowed = false;
          } catch { allowed = false; }
          verdict = { protect: prefs.protectCode, allowed };
          canvasAllowedCache.set(canvas, verdict);
        }
        if (!verdict.allowed) return text;
        const key = text.trim();
        if (key === '') return text;
        const entry = entryOf(key);
        if (entry && entry.t && entry.t !== key) {
          if ((entry.q < requiredTierFor(key, entry.c || '') || isStaleEntry(entry)) && !skipped.has(key)) {
            pendingStrings.add(key);
            schedule();
          }
          const lead = text.match(/^\s*/)[0];
          const trail = text.match(/\s*$/)[0];
          return lead + entry.t + trail;
        }
        if (!skipped.has(key)) pendingStrings.add(key);
        schedule();
        return text;
      }

      function patchCanvas(View) {
        if (!View || !prefs.translateCanvas) return;
        const protos = [];
        try { if (View.CanvasRenderingContext2D) protos.push(View.CanvasRenderingContext2D.prototype); } catch {}
        try {
          if (View.OffscreenCanvasRenderingContext2D) protos.push(View.OffscreenCanvasRenderingContext2D.prototype);
        } catch {}
        for (const proto of protos) {
          for (const name of ['fillText', 'strokeText', 'measureText']) {
            const original = proto[name];
            if (typeof original !== 'function' || original.__autoI18nPatched) continue;
            const patched = function (text, ...rest) {
              const canvas = this.canvas;
              if (canvas) {
                const next = canvasString(String(text), canvas);
                if (next !== String(text)) return original.call(this, next, ...rest);
              }
              return original.call(this, text, ...rest);
            };
            patched.__autoI18nPatched = true;
            try {
              proto[name] = patched;
              canvasPatches.push({ proto, name, original, patched });
            } catch {}
          }
        }
      }

      // Hook future open shadow roots at creation time. Roots that appear
      // after a scan would otherwise wait for an unrelated mutation nearby.
      function patchAttachShadow(View) {
        if (!View || !View.Element) return;
        try {
          const proto = View.Element.prototype;
          const original = proto.attachShadow;
          if (typeof original !== 'function' || original.__autoI18nPatched) return;
          const patched = function (options) {
            const root = original.call(this, options);
            // The creator always receives the root, even in closed mode, and
            // it is the same object the page receives. Holding that reference
            // lets us observe closed roots created from now on without
            // changing the mode: element.shadowRoot stays null for closed
            // roots, exactly as authored. Roots created before this patch
            // and declarative parser-created roots remain unreachable.
            try {
              if (root) attachTree(root);
            } catch {}
            return root;
          };
          patched.__autoI18nPatched = true;
          proto.attachShadow = patched;
          shadowPatches.push({ proto, original, patched });
        } catch {}
      }

      function unpatchShadow() {
        for (const patch of shadowPatches.splice(0)) {
          try {
            if (patch.proto.attachShadow === patch.patched) patch.proto.attachShadow = patch.original;
          } catch {}
        }
      }

      function unpatchCanvas() {
        for (const patch of canvasPatches.splice(0)) {
          try {
            if (patch.proto[patch.name] === patch.patched) patch.proto[patch.name] = patch.original;
          } catch {}
        }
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
        const current = attrValue(element, name);
        if (current === null) return;
        let record = attrRecords.get(element);
        if (!record) {
          record = {};
          attrRecords.set(element, record);
        }
        record[name] = { source: current, translated };
        if (name === 'value') element.value = translated;
        else element.setAttribute(name, translated);
      }

      function restoreAttr(element, name, source) {
        if (name === 'value') {
          if (captionValue(element) !== null) element.value = source;
        } else element.setAttribute(name, source);
      }

      async function flush() {
        if (!active || disposed || !prefs.enabled) return;
        if (flushing) { schedule(); return; }
        flushing = true;
        try { await flushOnce(); }
        finally {
          flushing = false;
          if (pendingTexts.size > 0 || pendingElements.size > 0 || pendingStrings.size > 0) {
            // Deferred keys wait for their retry timer instead of spinning.
            if (!retryTimer) schedule();
          } else scheduleRetry();
        }
      }

      async function flushOnce() {
        const texts = [...pendingTexts];
        pendingTexts.clear();
        const elements = [...pendingElements];
        pendingElements.clear();
        const strings = [...pendingStrings];
        pendingStrings.clear();
        const byKey = new Map();
        const contexts = new Map();
        for (const key of strings) {
          if (key !== '' && key.length <= 16000 && !byKey.has(key)) byKey.set(key, []);
        }
        for (const node of texts) {
          if (!node.isConnected) { textRecords.delete(node); continue; }
          const value = node.nodeValue;
          if (value === null) continue;
          // A node already showing a cached translation queues by its
          // recorded source, so upgrades replace the old text in place.
          const record = textRecords.get(node);
          const raw = record && value === record.translated ? record.source : value;
          if (!needsTranslation(raw) || skippedNode(node)) continue;
          const key = raw.trim();
          if (key === '' || key.length > 16000) continue;
          const list = byKey.get(key);
          if (list) list.push(node);
          else byKey.set(key, [node]);
          if (!contexts.has(key)) contexts.set(key, blockContext(node));
        }
        const attrJobs = [];
        for (const element of elements) {
          if (!element.isConnected || skippedNode(element)) continue;
          for (const name of attrNames(element)) {
            const value = attrValue(element, name);
            if (value === null || !needsTranslation(value)) continue;
            const key = value.trim();
            if (key === '' || key.length > 4000) continue;
            attrJobs.push({ element, name, key });
            if (!byKey.has(key)) byKey.set(key, []);
          }
        }
        const now = Date.now();
        const missing = [];
        const refreshKeys = [];
        const deferred = [];
        for (const key of byKey.keys()) {
          const entry = entryOf(key);
          const usable = Boolean(entry && entry.t && entry.t !== key);
          const freshHit = usable
            && entry.q >= requiredTierFor(key, contexts.get(key) || entry.c || '')
            && !isStaleEntry(entry, now);
          if (freshHit) {
            attempts.delete(key);
            retryAt.delete(key);
          } else if (skipped.has(key)) {
            continue;
          } else if ((retryAt.get(key) || 0) > now) {
            deferred.push(key);
          } else if (usable) {
            // Stored text exists but is lower tier or stale: keep showing
            // it and ask the host to refresh or upgrade it.
            refreshKeys.push(key);
          } else {
            missing.push(key);
          }
        }
        const requeue = (key) => {
          for (const node of byKey.get(key) || []) pendingTexts.add(node);
          for (const job of attrJobs) if (job.key === key) pendingElements.add(job.element);
          if (strings.includes(key)) pendingStrings.add(key);
        };
        for (const key of deferred) requeue(key);
        const failBatch = (batch) => {
          let any = false;
          for (const key of batch) {
            if (deferKey(key)) {
              requeue(key);
              any = true;
            }
          }
          return any;
        };
        let learned = false;
        const fresh = new Map();
        let retryPending = deferred.length > 0;
        const sendGroup = async (group, refreshStale) => {
          for (let index = 0; index < group.length; index += prefs.batchSize) {
            const batch = group.slice(index, index + prefs.batchSize);
            try {
              const { translations: values, untranslated, tiers: batchTiers } = await requestTranslations(
                batch, batch.map((key) => contexts.get(key) || ''), { refreshStale },
              );
              batch.forEach((key, offset) => {
                const value = values[offset];
                if (untranslated.has(key)) {
                  if (deferKey(key)) {
                    requeue(key);
                    retryPending = true;
                  }
                } else if (typeof value === 'string' && value !== '' && value !== key) {
                  fresh.set(key, value);
                  if (prefs.useCache) putEntry(key, value, batchTiers[offset] || 1, Date.now(), contexts.get(key) || '');
                  attempts.delete(key);
                  retryAt.delete(key);
                  learned = true;
                } else {
                  attempts.delete(key);
                  retryAt.delete(key);
                  skipped.add(key);
                }
              });
            } catch {
              if (failBatch(batch)) retryPending = true;
            }
          }
        };
        // Visible text first: on a cold start the initial scan queues the
        // whole page, and without ordering a menu opened right away would
        // wait behind hundreds of offscreen strings. Everything still
        // translates in the same flush; only the order changes.
        const viewKeys = new Set();
        for (const [key, nodes] of byKey) {
          for (const node of nodes) {
            const element = node.parentElement;
            if (element && nearViewport(element)) { viewKeys.add(key); break; }
          }
        }
        for (const job of attrJobs) {
          if (!viewKeys.has(job.key) && job.element && nearViewport(job.element)) viewKeys.add(job.key);
        }
        const visibleFirst = (keys) => {
          const visible = [];
          const rest = [];
          for (const key of keys) (viewKeys.has(key) ? visible : rest).push(key);
          return visible.concat(rest);
        };
        await sendGroup(visibleFirst(missing), false);
        await sendGroup(visibleFirst(refreshKeys), true);
        if (learned) saveCacheSoon();
        if (retryPending) scheduleRetry();
        if (skipped.size > 5000) skipped.clear();
        if (textRecords.size > 4000) {
          for (const node of textRecords.keys()) {
            if (!node.isConnected) textRecords.delete(node);
          }
        }
        if (disposed || !active || !prefs.enabled) return;
        for (const [key, nodes] of byKey) {
          const translated = fresh.get(key) ?? cached(key);
          if (translated === undefined || translated === key) continue;
          for (const node of nodes) {
            const value = node.nodeValue;
            if (value === null) continue;
            const record = textRecords.get(node);
            const raw = record && value === record.translated ? record.source : value;
            if (raw.trim() !== key) continue;
            if (record && value === record.translated && !fresh.has(key)) continue;
            applyText(node, translated);
          }
        }
        for (const job of attrJobs) {
          const translated = fresh.get(job.key) ?? cached(job.key);
          if (translated === undefined || translated === job.key) continue;
          const current = attrValue(job.element, job.name);
          if (current === null) continue;
          const record = attrRecords.get(job.element)?.[job.name];
          const raw = record && current === record.translated ? record.source : current;
          if (raw.trim() !== job.key) continue;
          if (record && current === record.translated && !fresh.has(job.key)) continue;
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
            const target = record.target;
            if (record.attributeName === 'src' && target.matches && target.matches('iframe, frame')) {
              attachFrame(target);
            } else {
              queueElement(target);
              touched = true;
            }
          }
        }
        for (const doc of frameDocs) discoverFrames(doc);
        if (touched) schedule();
      }

      function start() {
        if (disposed || active) return;
        if (!document.documentElement) { setTimeout(start, 100); return; }
        active = true;
        attached = new WeakSet();
        if (prefs.enabled) { attachDocument(document); schedule(); }
      }

      function restoreTranslated() {
        for (const [node, record] of textRecords) {
          if (node.isConnected && node.nodeValue === record.translated) node.nodeValue = record.source;
        }
        textRecords.clear();
        for (const [element, record] of attrRecords) {
          if (!element.isConnected) continue;
          for (const name of Object.keys(record)) {
            const value = record[name];
            if (attrValue(element, name) === value.translated) restoreAttr(element, name, value.source);
          }
        }
        attrRecords.clear();
        pendingTexts.clear();
        pendingElements.clear();
        pendingStrings.clear();
      }

      function stop() {
        active = false;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = null;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        for (const observer of observers) observer.disconnect();
        observers.clear();
        attached = new WeakSet();
        restoreTranslated();
      }

      return {
        start,
        stop,
        dispose() { stop(); disposed = true; unpatchCanvas(); unpatchShadow(); },
        refresh() {
          if (!prefs.enabled) { stop(); return; }
          if (!active) { start(); return; }
          // A refresh is a new chance: strings skipped after retry
          // exhaustion and deferred retries become eligible again.
          attempts.clear();
          retryAt.clear();
          skipped.clear();
          // Restore first so surfaces excluded by the new preferences revert,
          // then rescan. Cached strings reapply synchronously during the scan.
          for (const observer of observers) observer.disconnect();
          observers.clear();
          attached = new WeakSet();
          restoreTranslated();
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
      async clearCache() {
        memory.clear();
        try { localStorage.removeItem(CACHE_KEY); } catch {}
        try { localStorage.removeItem(LEGACY_CACHE_KEY); } catch {}
        try {
          const url = new URL('api/dsh-auto-i18n/cache/clear', document.baseURI).href;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          });
          if (!response.ok) return 'Server cache clear failed (' + response.status + ')';
          return null;
        } catch (error) { return error?.message || 'Server cache clear failed'; }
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
        style: { background: 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', color: 'var(--dsw-alias-text-primary, var(--dsw-alias-label-primary))', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 8px', fontSize: '13px' },
      }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label)));

      const toggle = (value, onChange, labelText) => h('button', {
        type: 'button', role: 'switch', 'aria-checked': !!value, 'aria-label': labelText,
        onClick: () => onChange(!value),
        style: { position: 'relative', width: '36px', height: '20px', flex: 'none', padding: 0, border: 'none', borderRadius: '999px', cursor: 'pointer', background: value ? 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary))' : 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', transition: 'background 150ms' },
      }, h('span', { style: { position: 'absolute', top: '2px', left: value ? '18px' : '2px', width: '16px', height: '16px', borderRadius: '50%', background: 'var(--dsw-alias-switch-thumb, #fff)', transition: 'left 150ms' } }));

      const input = (value, onChange, type, placeholder) => h('input', {
        type: type || 'text', value, placeholder: placeholder || '',
        onChange: (event) => onChange(event.target.value),
        style: { width: '220px', background: 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', color: 'var(--dsw-alias-text-primary, var(--dsw-alias-label-primary))', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 8px', fontSize: '13px' },
      });

      const button = (labelText, onClick, disabled) => h('button', {
        type: 'button', onClick, disabled: !!disabled,
        style: { background: 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', color: 'var(--dsw-alias-text-primary, var(--dsw-alias-label-primary))', border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '6px 10px', fontSize: '13px', cursor: 'pointer', marginLeft: '8px' },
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
        row('Clear cache', 'Deletes browser and disk translations. Seen text retranslates fresh with the current engine.', button('Clear cache', async () => {
          const error = await api.clearCache();
          setMessage(error || 'Cache cleared. Translating fresh.');
          engine?.refresh();
        }, false)),
        row('Attributes', 'Translates titles, placeholders, aria labels, and alt text.', toggle(state.translateAttributes, (v) => update({ translateAttributes: v }), 'Attributes')),
        row('Frames', 'Translates same origin iframe documents.', toggle(state.translateFrames, (v) => update({ translateFrames: v }), 'Frames')),
        row('SVG text', 'Translates text inside SVG icons, diagrams, and charts.', toggle(state.translateSvg, (v) => update({ translateSvg: v }), 'SVG text')),
        row('Canvas text', 'Substitutes cached translations when canvas text is drawn. Off by default because canvas labels have fixed space.', toggle(state.translateCanvas, (v) => update({ translateCanvas: v }), 'Canvas text')),
        row('Translate Markdown', 'Translates prose in plugin detail documents and other Markdown views.', toggle(state.translateMarkdown, (v) => update({ translateMarkdown: v }), 'Translate Markdown')),
        row('Protect code and Markdown', 'Skips code fences, inline code, and editors.', toggle(state.protectCode, (v) => update({ protectCode: v }), 'Protect code and Markdown')),
      );
    }

    function NavIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16;
      const stroke = {
        fill: 'none', stroke: 'currentColor', strokeWidth: 4.5,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      };
      return h('svg', {
        viewBox: '0 0 64 64', width: size, height: size, 'aria-hidden': true,
        style: { display: 'block' },
      },
        h('rect', { x: 6, y: 10, width: 31, height: 23, rx: 7, ...stroke }),
        h('path', { d: 'M14 33 L14 44 L25 33', ...stroke }),
        h('path', { d: 'M14.5 28 L21.5 18.5 L28.5 28 M17.2 24 H25.8', ...stroke }),
        h('rect', { x: 27, y: 29, width: 31, height: 23, rx: 7, ...stroke }),
        h('path', { d: 'M46 52 L46 61 L36 52', ...stroke }),
        h('path', { d: 'M42.5 34.5 V47 M35 40.5 H50 M42.5 40.5 L37 47 M42.5 40.5 L48 47 M42.5 32.5 h.1', ...stroke }),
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
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'auto-translate',
        }, NavIcon));
      },
    };
  },
});
