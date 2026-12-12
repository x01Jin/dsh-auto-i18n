# Security Policy

## Supported versions

Only the latest published 0.2.x release receives security fixes. Older
versions are provided as-is; upgrade to the latest release to receive fixes.

| Version | Supported          |
| ------- | ------------------ |
| 0.2.x   | :white_check_mark: |
| < 0.2.x | :x:                |

## Reporting a vulnerability

Please do not open a public issue for security vulnerabilities.

Report vulnerabilities privately through GitHub Private Vulnerability
Reporting:

https://github.com/x01Jin/dsh-auto-i18n/security/advisories/new

If private reporting is unavailable, contact the maintainer through the
GitHub profile instead of opening a public issue:

https://github.com/x01Jin

Include as much detail as you can: the affected version, the install spec you
used (npm, GitHub, or local directory), reproduction steps, and the impact you
observed.

## What to expect

Reports are reviewed on a best-effort basis by the maintainer. Confirmed
vulnerabilities are fixed in a new patch release, published through the normal
tag driven release flow, and credited in the release notes unless you prefer
to remain anonymous.

## Scope notes

- The plugin sends selected interface text to Google's anonymous translate
  endpoint, and to Gemini only when a user saves a Gemini API key and selects
  a Gemini quality option. The key is stored in the DSH credential store and
  is never echoed back or committed to this repository.
- Translation results are cached on disk and in browser local storage. The
  cache can be cleared from the plugin settings page.
