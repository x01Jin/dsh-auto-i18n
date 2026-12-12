# Contributing

Thanks for helping improve dsh-auto-i18n. This plugin translates foreign
interface text in DeepSeek Harness into English in the web UI and the Desktop
app shell.

## Development setup

- Node.js 24.9 or newer (the latest LTS release is recommended)
- DeepSeek Harness 0.2.2-rc.5 or newer, below 0.4.0

There are no runtime dependencies. `index.js` and `client.js` are plain ES
modules that run inside the host.

Before installing a checkout as a bundle, run:

```sh
node --check index.js
node --check client.js
npm test
```

Client changes need a page reload. Host changes need a reinstall or an app
restart.

## Guidelines

- Keep the plugin dependency free. Do not add new dependencies without opening
  an issue to discuss them first.
- Keep `dsh.client.platform` set to `"web"`. The host loader only accepts that
  value for client plugins, and the Desktop app loads the same client shell.
  Changing it stops the client from loading.
- English is the primary language of the plugin UI and documentation. The
  `locale/zh.json` file is the Chinese alternative for the bundle title and
  description; keep its wording aligned with `locale/en.json`.
- Do not add secrets, API keys, or personal credentials to the repository.
  The optional Gemini key is stored by users in the DSH credential store.
- Keep changes focused. One concern per pull request makes review faster.

## Reporting bugs

Use the bug report issue template. Include your DeepSeek Harness version, the
install spec you used (npm, GitHub, or local directory), and the exact steps
that reproduce the problem.

To report a security vulnerability, follow [SECURITY.md](SECURITY.md) instead
of opening a public issue.

## Release process

Releases are tag driven:

1. Bump `version` in `package.json` and commit.
2. Tag the commit `v<version>` so the tag matches `package.json` exactly, then
   push the tag.

Pushing the tag runs the Publish to npm workflow: it verifies the tag matches
the version, runs `npm test`, publishes to npm with Trusted Publishing
(no stored token, provenance signed automatically), waits for the version to
become visible on the registry, and creates the GitHub Release. Tags with a
prerelease suffix publish to the `next` dist-tag instead of `latest`.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
