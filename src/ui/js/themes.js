import { t } from './i18n.js';
import { ACCENTS, BASES, themeColors } from '/shared/themes.mjs';

// Colour themes: a background and a main colour (shared/themes.mjs). Every colour of the app comes
// from the properties set here.
export const THEME_BASES = Object.entries(BASES).map(([id, base]) => ({ id, name: t(base.name), colors: base.colors }));
export const THEME_ACCENTS = Object.entries(ACCENTS).map(([id, accent]) => ({ id, name: t(accent.name), ...accent }));

export function applyTheme(theme, accent) {
  const chosen = themeColors(theme, accent);
  const root = document.documentElement;
  for (const [name, value] of Object.entries(chosen.colors)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = chosen.scheme;
  root.dataset.theme = chosen.base;
  root.dataset.scheme = chosen.scheme;
  return chosen;
}
