# dsh-auto-i18n

[![npm version](https://img.shields.io/npm/v/@x01jin%2Fdsh-auto-i18n)](https://www.npmjs.com/package/@x01jin/dsh-auto-i18n)
[![Publish to npm](https://img.shields.io/github/actions/workflow/status/x01Jin/dsh-auto-i18n/publish.yml?label=publish)](https://github.com/x01Jin/dsh-auto-i18n/actions/workflows/publish.yml)
[![CI](https://img.shields.io/github/actions/workflow/status/x01Jin/dsh-auto-i18n/ci.yml?label=ci)](https://github.com/x01Jin/dsh-auto-i18n/actions/workflows/ci.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/x01Jin/dsh-auto-i18n/codeql.yml?label=codeql)](https://github.com/x01Jin/dsh-auto-i18n/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/github/license/x01Jin/dsh-auto-i18n)](LICENSE)

Translates foreign interface text in DeepSeek Harness into English in the web UI and in the Desktop app shell, which runs the same client. Covered: plugin rows and descriptions, Markdown detail documents, labels, menus, tooltips, attributes, the window title, SVG text, canvas text (opt-in), shadow DOM, same-origin iframes, and separate plugin helper windows.

## Install

Open Plugins and select Add plugin. The dialog accepts these specs:

- npm package: `@x01jin/dsh-auto-i18n` (registry installs receive update checks)
- GitHub shorthand: `github:x01Jin/dsh-auto-i18n`
- GitHub URL: `https://github.com/x01Jin/dsh-auto-i18n`, optionally pinned to a commit with `#<40 character sha>`
- absolute local directory: `<absolute path to a dsh-auto-i18n checkout>`

The plugin is published to npm under the scoped name `@x01jin/dsh-auto-i18n`. The unscoped name `dsh-auto-i18n` on npm is a different plugin.

## Configure

Open Settings, then Auto translate. The page contains every control for this plugin.

Defaults on a fresh install: Enabled on, Engine Google, Quality Balanced, Gemini model `gemini-flash-lite-latest`, Batch size 24, Concurrency 4, Debounce 140 ms, Local cache on, Attributes on, Frames on, Translate Markdown on, SVG text on, Canvas text off, Protect code on.

Engine options:

- Google uses the built in keyless route through the shipped translator service. It needs no account or key.
- Google plus Gemini adds a quality pass through Google AI Studio. Save a key on the page. The key goes to the DSH credential store and is never echoed back. The model field accepts any Gemini model id, including rolling aliases such as `gemini-flash-lite-latest`.

Quality options:

- Fast sends the source to Gemini directly. Google is called only as a fallback when the Gemini path produces nothing.
- Balanced uses the Google draft and asks Gemini to review strings of 24 characters or more, plus short fragments that sit inside a much longer block, where isolated fragments are the ambiguous ones.
- Max asks Gemini to review every string and costs the most on first sight of each string. After that the reviewed result is cached.

Other controls set batch size, concurrency, debounce, and the coverage toggles. The Clear cache button deletes browser and disk translations so the next view retranslates fresh with the current engine. The Concurrency setting applies to machine-draft workers; Gemini calls are serialized by the host regardless (see Behavior).

Canvas text is off by default. When turned on, cached translations are substituted as canvas text is drawn and measured, so layouts size for the English text, and new strings are learned for later draws. Animated canvases that redraw continuously pick up translations on their next frame. Canvas labels have fixed space, so longer English text can overflow. Terminals, editors, and code views are always skipped.

## Behavior

Discovery runs on a MutationObserver plus tree scans over the document, shadow roots created after the client installs (open roots directly, and closed roots captured through the `attachShadow` return value without changing the mode the page sees), and same-origin iframe documents, including nested ones and frames whose `src` changes. An iframe element's own attributes, such as its title, are translated even when the frame is cross-origin and its contents are not. Text nodes, the document title, SVG text, and the attributes `placeholder`, `title`, `aria-label`, `aria-description`, `alt`, and `label` are covered, along with the `value` of submit, button, and reset inputs. Markdown prose in plugin detail documents is translated with its surrounding block sent as context, so short fragments keep their meaning when Gemini reviews them. Cached translations reapply in the same mutation turn when React rerenders a node, so source text does not flash back, and turning the switch off restores the original text. On a cold start, text in or near the viewport is translated before offscreen text, so visible surfaces never wait behind the full page backlog; everything still translates in the same flush. Texts up to 16,000 characters are segmented at sentence boundaries on the host; attributes are capped at 4,000 characters.

The client declares `platform: "web"` because the host loader only accepts that value for client plugins. The Desktop app loads the same client shell, so `web` is also the Desktop value. Changing it stops the client from loading.

### Cache and updates

Each source string has one entry on disk (`$DSH_HOME/auto-i18n-cache-v3.json`) and one in browser storage: the translation, a tier, a timestamp, and the surrounding block context seen when it was learned. That stored context later feeds AI refinement even when a later view supplies no context of its own. Tier 1 is a machine draft from Google or Bing. Tier 2 is an AI-reviewed or AI-direct result. A request never downgrades: a stored tier 2 entry serves Google and Balanced requests with no provider call, and a stored tier 1 entry seeds the Gemini review on upgrade, so Google is not called again for that string. Draft entries refresh after 30 days and AI entries after 90 days, and only when the text is actually seen again: the cached text shows instantly while the refresh runs, then swaps in place. On first load after this release, the previous v2 cache files on disk and in the browser are migrated automatically and the old files removed after the new format saves. Turning Local cache off bypasses both stores.

### AI budget

Gemini is spent sparingly by construction. Identical strings are deduplicated; reviews are batched into one call of up to 24 strings or 12,000 source characters; only one Gemini call is ever in flight, calls are spaced at least 1 second apart, and the host self-limits to 12 calls per minute. Context is sent only when the surrounding block adds information beyond the string itself. A string whose batch fails keeps its machine draft and cools down for 10 minutes instead of retrying into a rate limit. Because tier 2 results are cached, each unique string is AI-reviewed at most once per 90-day entry lifetime. Quality is enforced in code, not just in the prompt: placeholders, variables, URLs, code spans, tags, and Markdown constructs must survive translation exactly, the temperature is 0.2, and any output that fails validation falls back to the machine draft and is never stored as tier 2.

Failed translations retry with backoff (2 s, 6 s, 15 s, 40 s, 90 s, 3 min), then rest until the settings page refreshes the engine or the page reloads. The host also pauses provider calls for 60 seconds after repeated provider failures.

## Privacy

Selected interface text is sent to Google's anonymous translate endpoint through the DSH translator service, and to Gemini only when a key is saved and a Gemini engine option is selected. The Gemini key stays in the DSH credential store and is never echoed back. No key is used for the Google route. Source strings and their translations are cached on disk and in this browser; use Clear cache on the settings page to delete both.

## Limits

Some surfaces sit outside the web page entirely, and this plugin reaches only as far as its supported APIs allow:

- Native menus, the tray, dialogs, and the shell welcome and update pages are built by the Electron main process and follow the desktop language. Setting DSH to English covers them; this plugin covers the web layer. Plugin code runs in a spawned host process with no access to Electron menu or window APIs, so it cannot relabel native chrome.
- Cross-origin iframe contents cannot be read from the page, and the host process has no main-process frame access to inject a translator. The frame element's own attributes, such as its title, are still translated.
- Separate plugin helper windows are local file pages in their own Electron windows and never load the DSH client. For every installed plugin built on the shared electron-helper template, this plugin installs a small static label shim into its helper page at startup, generated from learned translations plus built-in UI labels, with no network calls from the helper. User-named content outside the dictionary stays as authored, and shims reapply themselves after plugin updates.
- Strings compiled into the web bundles are covered once rendered into the DOM. Strings that live only in the main process or shell pages stay in the desktop language.
- Shadow roots created before this client loads, and closed roots created declaratively by the HTML parser, cannot be observed. Closed roots created after load are captured at creation without changing their encapsulation.
- Canvas text is covered only when the Canvas text setting is on and only for draws after a translation is learned; animated canvases pick translations up on their next frame, static one-time draws stay as drawn until the app redraws, and longer English text can overflow fixed canvas space.
- Code, terminals, and editors are skipped while Protect code is on (the default), and terminal and editor canvases are skipped in canvas mode regardless, so code content stays exactly as authored. This skip is deliberate protection, the one limit accepted by design.

## Requirements

- DeepSeek Harness 0.2.2-rc.5 lineage or 0.3.0-rc.2 lineage (below 0.4.0), web UI or Desktop app; verified live on 0.2.2-rc.5 and 0.3.0-rc.2
- Node.js 24.9 or newer
- Network access to the translation endpoints

## Files

- `index.js`: Host route, Google and Gemini calls, batched AI review with placeholder validation, tiered disk cache, clear-cache route
- `client.js`: DOM engine, settings section, browser cache, credential UI
- `cordis.patch.yml`: translator service row and plugin row
- `locale/`: bundle title and description
- `test/index.test.mjs`: host route tests, run with `npm test`
- `.github/workflows/`: tag-driven npm publish and CodeQL workflows
- `CONTRIBUTING.md`, `SECURITY.md`, `ACCESSIBILITY.md`, `CODE_OF_CONDUCT.md`, `LICENSE`: repository community files (not shipped in the npm package)

## Development

See [CONTRIBUTING.md](https://github.com/x01Jin/dsh-auto-i18n/blob/main/CONTRIBUTING.md) for setup, checks, guidelines, and the release process.

## License

MIT. See [LICENSE](LICENSE).
