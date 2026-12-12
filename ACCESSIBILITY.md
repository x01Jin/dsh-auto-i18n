# Accessibility

dsh-auto-i18n exists to make DeepSeek Harness readable in English when parts
of the interface or installed plugins ship in another language. Coverage and
limits are stated once in the README Behavior and Limits sections; this file
records only the accessibility-specific facts.

## What helps

- Translated attributes include `aria-label`, `aria-description`, and `alt`,
  so assistive names follow the visible text language. The window title is
  translated as well.
- The plugin settings page uses the standard DSH settings controls, and the
  engine skips its own settings page, so those controls and labels stay
  completely stable while translation is on.
- Turning translation off restores the original text exactly, putting the
  interface back to its authored state.

## Known limitations

The full list is in the README Limits section. The ones that matter most for
accessibility are:

- Shadow roots created before the client loads or by the HTML parser,
  cross-origin frame contents, main-process strings, and native menus stay
  untranslated, including for assistive tools that could otherwise read them.
  Native menus follow the desktop language setting instead.
- Canvas text (when enabled) can overflow fixed label space with longer
  English text, and text already drawn on a canvas is not retroactively
  translated.
- Code, terminals, and editors are skipped by design while Protect code is
  on, so code content stays exactly as authored.

## Reporting barriers

Open an issue with the bug report template and describe the barrier: where it
appears, what you expected, and what happened instead. Screenshots help when
the barrier is visual.
