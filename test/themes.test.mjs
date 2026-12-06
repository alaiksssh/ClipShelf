import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCENTS, BASES, accentOn, resolveTheme, shownBase, themeColors } from '../src/shared/themes.mjs';

test('the themes of older versions become a background and a colour', () => {
  assert.deepEqual(resolveTheme('periph'), { base: 'grey', accent: 'cyan' });
  assert.deepEqual(resolveTheme('sakura'), { base: 'grey', accent: 'pink' });
  assert.deepEqual(resolveTheme('forest', 'red'), { base: 'grey', accent: 'red' }, 'a colour chosen since stays');
  assert.deepEqual(resolveTheme('oled'), { base: 'oled', accent: 'cyan' });
  assert.deepEqual(resolveTheme(undefined, 'nope'), { base: 'grey', accent: 'cyan' });
  assert.deepEqual(resolveTheme('light', 'violet'), { base: 'light', accent: 'violet' });
});

test('every background with every colour gives the same properties', () => {
  const names = Object.keys(themeColors('grey', 'cyan').colors).sort();
  for (const base of Object.keys(BASES)) {
    for (const accent of Object.keys(ACCENTS)) {
      const theme = themeColors(base, accent);
      assert.deepEqual(Object.keys(theme.colors).sort(), names, `${base} ${accent}`);
      assert.equal(theme.colors.accent, accentOn(base, accent));
      assert.match(theme.colors.accent, /^#[0-9a-f]{6}$/, `${base} ${accent}`);
      for (const value of Object.values(theme.colors)) assert.match(value, /^#[0-9a-f]{6}([0-9a-f]{2})?$/, `${base} ${accent}`);
    }
  }
  assert.equal(themeColors('light', 'blue').scheme, 'light');
  assert.equal(themeColors('light', 'blue').colors['on-accent'], '#ffffff');
  assert.equal(themeColors('oled', 'blue').colors['on-accent'], '#000000');
});

test('seven backgrounds and nine colours, as in MediaDeck and GearScope', () => {
  assert.deepEqual(Object.keys(BASES), ['auto', 'grey', 'oled', 'ocean', 'pastel', 'mono', 'light']);
  assert.deepEqual(Object.keys(ACCENTS), ['cyan', 'blue', 'violet', 'pink', 'red', 'orange', 'green', 'yellow', 'white']);
  assert.deepEqual(resolveTheme('ocean', 'white'), { base: 'ocean', accent: 'white' });
});

test('Auto is Grey while Windows is dark and Light while it is light', () => {
  assert.equal(shownBase('auto', true), 'grey');
  assert.equal(shownBase('auto', false), 'light');
  assert.equal(shownBase('ocean', false), 'ocean', 'only Auto follows Windows');
  const dark = themeColors('auto', 'violet', { dark: true });
  const light = themeColors('auto', 'violet', { dark: false });
  assert.equal(dark.base, 'auto');
  assert.deepEqual([dark.shown, dark.scheme, dark.colors.bg, dark.colors.accent], ['grey', 'dark', BASES.grey.colors.bg, ACCENTS.violet.dark]);
  assert.deepEqual([light.shown, light.scheme, light.colors.bg, light.colors.accent], ['light', 'light', BASES.light.colors.bg, ACCENTS.violet.light]);
});

test('Pastel softens the main colour and the colours of kinds; Ocean and Mono bring theirs', () => {
  assert.equal(themeColors('pastel', 'cyan').colors.accent, ACCENTS.cyan.soft);
  assert.equal(themeColors('pastel', 'cyan').colors.ok, '#86efac');
  assert.equal(themeColors('ocean', 'cyan').colors.net, '#38bdf8');
  assert.equal(themeColors('mono', 'cyan').colors.accent, ACCENTS.cyan.dark, 'the main colour stays the chosen one');
  assert.equal(themeColors('mono', 'cyan').colors.low, '#f87171', 'deaths stay red');
  assert.equal(themeColors('light', 'white').colors.accent, '#3f3f46', 'white is dark grey on the light background');
});
