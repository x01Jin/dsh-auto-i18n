# Contributing

Thanks for helping improve dsh-auto-i18n, the plugin that translates foreign
interface text in DeepSeek Harness into English.

## Development setup

- Node.js 24.9 or newer (releases are built on Node 26 in CI)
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
- Keep `dsh.client.platform` set to `"web"` for the reason stated in the
  README Behavior section. Changing it stops the client from loading.
- English is the primary language of the plugin UI and documentation. The
  `locale/zh.json` file is the Chinese alternative for the bundle title and
  description; keep its wording aligned with `locale/en.json`.
- Do not add secrets, API keys, or personal credentials to the repository.
  The optional Gemini key is stored by users in the DSH credential store.
- Keep changes focused. One concern per pull request makes review faster.
- If you change cache formats, tiers, or TTLs, keep the host and client rules
  in sync and add migration tests for the old format.
- Update README Behavior and Limits in the same change that alters engine
  behavior. `ACCESSIBILITY.md` links to those sections instead of restating
  them, so keep the link sections accurate.

## Reporting bugs

Use the bug report issue template. Include your DeepSeek Harness version, the
install spec you used (npm, GitHub, or local directory), your Auto translate
settings (engine, quality, and toggles, never your API key), and the exact
steps that reproduce the problem.

To report a security vulnerability, follow [SECURITY.md](SECURITY.md) instead
of opening a public issue.

## Branch protection

The `main` branch is protected by the `main-protection` repository ruleset.
Changes land through pull requests only: direct pushes, force pushes, and
deletion are blocked, history stays linear, and the CI `test` check must pass
on an up to date branch before merge. This repository has a single
maintainer, so pull requests require no approval count. Open the pull
request, let CI pass, then merge by squash.

## Release process

Releases are tag driven:

1. Bump `version` in `package.json`, commit on a branch, and merge the pull
   request into `main`.
2. Tag the resulting `main` commit `v<version>` so the tag matches
   `package.json` exactly, then push the tag.

Pushing the tag runs the Publish to npm workflow: it verifies the tag matches
the version, runs `npm test`, publishes to npm with Trusted Publishing
(no stored token, provenance signed automatically), waits for the version to
become visible on the registry, and creates the GitHub Release. Tags with a
prerelease suffix publish to the `next` dist-tag instead of `latest`.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
