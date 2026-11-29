import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCENTS, BASES, resolveTheme, themeColors } from '../src/shared/themes.mjs';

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
      assert.equal(theme.colors.accent, ACCENTS[accent][theme.scheme]);
    }
  }
  assert.equal(themeColors('light', 'blue').scheme, 'light');
  assert.equal(themeColors('light', 'blue').colors['on-accent'], '#ffffff');
  assert.equal(themeColors('oled', 'blue').colors['on-accent'], '#000000');
});
