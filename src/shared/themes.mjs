// Colour themes: a background (grey, OLED black or light) and a main colour, chosen apart. Every
// colour of the app comes from the CSS properties these give. The main process keeps the colours of
// the window bar in step (THEME_BARS in main.js).

/** Background, surfaces, text and lines. `scheme` tells Chromium how to draw its own controls. */
export const BASES = {
  grey: {
    name: 'theme.grey',
    scheme: 'dark',
    colors: {
      bg: '#161618', surface: '#1e1e21', 'surface-alt': '#28282c', text: '#ececee', dim: '#9a9aa3', off: '#56565d',
      border: '#ffffff1a', track: '#ffffff1a', hover: '#ffffff12',
    },
  },
  oled: {
    name: 'theme.oled',
    scheme: 'dark',
    colors: {
      bg: '#000000', surface: '#0a0a0b', 'surface-alt': '#141416', text: '#f5f5f5', dim: '#8a8a8f', off: '#45454a',
      border: '#ffffff17', track: '#ffffff1a', hover: '#ffffff10',
    },
  },
  light: {
    name: 'theme.light',
    scheme: 'light',
    colors: {
      bg: '#eef0f3', surface: '#ffffff', 'surface-alt': '#f4f5f7', text: '#17191e', dim: '#5c6370', off: '#a2a8b3',
      border: '#00000021', track: '#00000017', hover: '#0000000d',
    },
  },
};

// The colours of kinds of things (kills, tracks, disks…): bright on dark, deeper on light, to stay readable.
const STATUS = {
  dark: {
    cpu: '#818cf8', gpu: '#22d3ee', ram: '#f472b6', net: '#fb923c', disk: '#2dd4bf', charge: '#60a5fa',
    ok: '#4ade80', warn: '#fbbf24', low: '#f87171', violet: '#a78bfa', liked: '#f472b6',
  },
  light: {
    cpu: '#4f46e5', gpu: '#0891b2', ram: '#db2777', net: '#ea580c', disk: '#0d9488', charge: '#2563eb',
    ok: '#16a34a', warn: '#b45309', low: '#dc2626', violet: '#7c3aed', liked: '#db2777',
  },
};

/** The main colour: buttons, selection, bars, the playhead. Each has a deeper shade for the light background. */
export const ACCENTS = {
  cyan: { name: 'accent.cyan', dark: '#22d3ee', light: '#0891b2' },
  blue: { name: 'accent.blue', dark: '#60a5fa', light: '#2563eb' },
  violet: { name: 'accent.violet', dark: '#a78bfa', light: '#7c3aed' },
  pink: { name: 'accent.pink', dark: '#f472b6', light: '#db2777' },
  red: { name: 'accent.red', dark: '#f87171', light: '#dc2626' },
  orange: { name: 'accent.orange', dark: '#fb923c', light: '#ea580c' },
  green: { name: 'accent.green', dark: '#4ade80', light: '#16a34a' },
  yellow: { name: 'accent.yellow', dark: '#facc15', light: '#a16207' },
};

export const DEFAULT_BASE = 'grey';
export const DEFAULT_ACCENT = 'cyan';

// The themes of 1.13 and before, each a background and a colour: what a user had chosen stays close.
export const OLD_THEMES = {
  periph: ['grey', 'cyan'], graphite: ['grey', 'blue'], midnight: ['grey', 'violet'],
  oled: ['oled', 'cyan'], sakura: ['grey', 'pink'], forest: ['grey', 'green'],
};

/** A background and a colour that exist, from anything saved. */
export function resolveTheme(theme, accent) {
  const old = Object.hasOwn(OLD_THEMES, theme) && !Object.hasOwn(BASES, theme) ? OLD_THEMES[theme] : null;
  const base = Object.hasOwn(BASES, theme) ? theme : old?.[0] || DEFAULT_BASE;
  const main = Object.hasOwn(ACCENTS, accent) ? accent : old?.[1] || DEFAULT_ACCENT;
  return { base, accent: main };
}

/** Every CSS property of a theme, with the colour-scheme it is drawn in. */
export function themeColors(theme, accent) {
  const chosen = resolveTheme(theme, accent);
  const base = BASES[chosen.base];
  const tone = base.scheme;
  const main = ACCENTS[chosen.accent][tone];
  return {
    ...chosen,
    scheme: tone,
    colors: {
      ...base.colors,
      ...STATUS[tone],
      accent: main,
      // Text on the main colour: dark on the bright shades of dark themes, white on the deep ones.
      'on-accent': tone === 'dark' ? base.colors.bg === '#000000' ? '#000000' : '#0d0e11' : '#ffffff',
    },
  };
}
