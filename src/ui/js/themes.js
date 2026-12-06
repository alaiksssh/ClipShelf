import { t } from './i18n.js';
import { ACCENTS, BASES, accentOn, resolveTheme, shownBase, themeColors } from '/shared/themes.mjs';

// Colour themes: a background and a main colour (shared/themes.mjs). Every colour of the app comes
// from the properties set here. "Auto" follows Windows: Chromium reports its light or dark mode.
export const THEME_BASES = Object.entries(BASES).map(([id, base]) => ({ id, name: t(base.name), auto: Boolean(base.auto), colors: base.colors }));
export const THEME_ACCENTS = Object.entries(ACCENTS).map(([id, accent]) => ({ id, name: t(accent.name), ...accent }));

const windowsDark = matchMedia('(prefers-color-scheme: dark)');
let applied = null;

/** Whether Windows is in dark mode now. */
export const isWindowsDark = () => windowsDark.matches;

/** The colours of a background as drawn now ("Auto" as Windows is), and the shade of `accent` on it. */
export function previewOf(theme, accent) {
  const chosen = resolveTheme(theme, accent);
  const shown = shownBase(chosen.base, isWindowsDark());
  return { colors: BASES[shown].colors, accent: accentOn(shown, chosen.accent) };
}

export function applyTheme(theme, accent) {
  applied = [theme, accent];
  const chosen = themeColors(theme, accent, { dark: isWindowsDark() });
  const root = document.documentElement;
  for (const [name, value] of Object.entries(chosen.colors)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = chosen.scheme;
  root.dataset.theme = chosen.base;
  root.dataset.shown = chosen.shown;
  root.dataset.scheme = chosen.scheme;
  return chosen;
}

// Windows switched between light and dark: "Auto" follows at once.
windowsDark.addEventListener('change', () => {
  if (applied && BASES[applied[0]]?.auto) applyTheme(...applied);
});
