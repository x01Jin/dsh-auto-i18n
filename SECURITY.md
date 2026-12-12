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

- The optional Gemini key is stored in the DSH credential store and is never
  echoed back or committed to this repository. What text leaves the machine,
  and to whom, is described in the README Privacy section.
- Source strings and translations are cached on disk and in browser storage.
  Clear them any time with the Clear cache button in Settings, Auto translate.
- Only interface text selected by the engine is sent for translation. Code,
  terminals, and editors are skipped while Protect code is on (the default).
