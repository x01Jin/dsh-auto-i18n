# Accessibility

dsh-auto-i18n exists to make DeepSeek Harness readable in English when parts
of the interface or installed plugins ship in another language. This file
states what the plugin covers, where its limits are, and how to report
barriers.

## What is covered

- Interface text in the web UI and the Desktop app shell, including plugin
  rows, plugin descriptions, Markdown detail documents, labels, menus,
  tooltips, the window title, and SVG text
- Text inside open shadow DOM trees and same-origin iframe pages
- Optional canvas text substitution when the Canvas text setting is on and a
  translation is already cached for that draw
- The plugin settings page in Settings, with every control operable through
  the standard DSH settings UI

## Known limitations

- Strings compiled into the app package, the Electron main process menus, and
  cross-origin iframes are outside this plugin's reach.
- Closed shadow roots cannot be observed.
- Canvas text is covered only with the Canvas text setting on and a cached
  translation for that draw. Canvas labels have fixed space, so longer
  English text can overflow.
- Terminals, editors, and code views are always skipped by design, so code
  content stays exactly as authored.
- The switch that turns translation off restores original text.

## Reporting barriers

Open an issue with the bug report template and describe the barrier: where it
appears, what you expected, and what happened instead. Screenshots help when
the barrier is visual.
