# dsh-auto-i18n

[![npm version](https://img.shields.io/npm/v/@x01jin%2Fdsh-auto-i18n)](https://www.npmjs.com/package/@x01jin/dsh-auto-i18n)
[![Publish to npm](https://img.shields.io/github/actions/workflow/status/x01Jin/dsh-auto-i18n/publish.yml?label=publish)](https://github.com/x01Jin/dsh-auto-i18n/actions/workflows/publish.yml)
[![License: MIT](https://img.shields.io/github/license/x01Jin/dsh-auto-i18n)](LICENSE)

Translates foreign interface text in DeepSeek Harness into English in the web UI and in the Desktop app shell, which runs the same client. Plugin rows, plugin descriptions, Markdown detail documents, labels, menus, tooltips, the window title, SVG text, open shadow DOM content, and same origin iframe pages are covered.

## Install

Open Plugins and select Add plugin. The dialog accepts these specs:

- npm package: `@x01jin/dsh-auto-i18n` (registry installs receive update checks)
- GitHub shorthand: `github:x01Jin/dsh-auto-i18n`
- GitHub URL: `https://github.com/x01Jin/dsh-auto-i18n`, optionally pinned to a commit with `#<40 character sha>`
- absolute local directory: `C:\Users\Alexander\Documents\dev\dsh-auto-i18n`

The plugin is published to npm under the scoped name `@x01jin/dsh-auto-i18n`. The unscoped name `dsh-auto-i18n` on npm is a different plugin.

## Configure

Open Settings, then Auto translate. The page contains every control for this plugin.

Defaults on a fresh install: Enabled on, Engine Google, Quality Balanced, Gemini model `gemini-flash-lite-latest`, Batch size 24, Concurrency 4, Debounce 140 ms, Local cache on, Attributes on, Frames on, Translate Markdown on, SVG text on, Canvas text off, Protect code on.

Engine options:

- Google uses the built in keyless route through the shipped translator service. It needs no account or key.
- Google plus Gemini adds a quality pass through Google AI Studio. Save a key on the page. The key goes to the DSH credential store and is never echoed back. The model field accepts any Gemini model id, including rolling aliases such as `gemini-flash-lite-latest`.

Quality options:

- Fast sends the source to Gemini directly when a key is present.
- Balanced uses the Google draft and asks Gemini to edit strings of 24 characters or more.
- Max asks Gemini to review every string and costs the most.

Other controls set batch size, concurrency, debounce, local cache, attributes, frames, Markdown translation, SVG text, canvas text, and code protection. Lower concurrency if the translation route returns rate limit errors.

Canvas text is off by default. When turned on, cached translations are substituted as canvas text is drawn, and new strings are learned for later draws. Canvas labels have fixed space, so longer English text can overflow. Terminals, editors, and code views are always skipped.

## Behavior

The client sends foreign text to a Host route in bounded batches. The Host translates through the DSH translator service, then applies a Gemini review when selected. Markdown prose in plugin detail documents is translated with its surrounding paragraph as context, so short fragments keep their meaning. Cached translations reapply in the same mutation turn when React rerenders a node, so the source text does not flash back. Failed batches retry with backoff instead of being marked untranslatable. Code fences, inline code, editors, conversation output, and native menus stay untouched.

The client declares `platform: "web"` because the host loader only accepts that value for client plugins. The Desktop app loads the same client shell, so `web` is also the Desktop value. Changing it stops the client from loading.

Translations are cached at `$DSH_HOME/auto-i18n-cache-v2.json` and in browser local storage. The switch restores original text when turned off.

## Privacy

Selected text is sent to Google's anonymous translate endpoint, and to Gemini only when a key is saved and Gemini is selected. The Gemini key stays in the DSH credential store. No key is used for the Google route.

## Limits

Strings compiled into the app package, the Electron main process menus, and cross origin iframes are outside this plugin's reach. Closed shadow roots cannot be observed. Canvas text is covered only when the Canvas text setting is on and a translation is already cached for that draw.

## Requirements

- DeepSeek Harness 0.2.2-rc.5 or newer (below 0.4.0), web UI or Desktop app
- Node.js 24.9 or newer
- Network access to the translation endpoints

## Files

- `index.js`: Host route, Google and Gemini calls, disk cache
- `client.js`: DOM engine, settings section, browser cache, credential UI
- `cordis.patch.yml`: translator service row and plugin row
- `locale/`: bundle title and description
- `test/index.test.mjs`: Host route tests, run with `npm test`
- `.github/workflows/publish.yml`: tag driven npm publish and GitHub Release workflow

## Development

Check syntax and run tests before installing:

```sh
node --check index.js
node --check client.js
npm test
```

Install the directory as a bundle. Client changes need a page reload. Host changes need a reinstall or an app restart.

## Release

Releases are tag driven:

1. Bump `version` in `package.json` and commit.
2. Tag the commit `v<version>` so the tag matches `package.json` exactly, then push the tag.

Pushing the tag runs the Publish to npm workflow: it verifies the tag matches the version, runs `npm test`, publishes to npm with Trusted Publishing (no stored token, provenance signed automatically), waits for the version to become visible on the registry, and creates the GitHub Release. Tags with a prerelease suffix publish to the `next` dist-tag instead of `latest`.

## License

MIT
