import { h } from './dom.js';
import { applyTheme } from './themes.js';
import { shortcutList } from './shortcuts.js';
import { setShortcuts } from './keys.js';
import { translatePage } from './i18n.js';

const params = new URLSearchParams(location.search);
applyTheme(params.get('theme'), params.get('accent'));
try {
  setShortcuts(JSON.parse(params.get('keys') || '{}'));
} catch {
  // The keys of the app as it comes.
}
translatePage();

document.querySelector('#shortcuts').replaceChildren(...shortcutList().map(([group, keys]) => h('section', {},
  h('h2', { class: 'caption' }, group),
  h('div', { class: 'keys' }, keys.flatMap(([key, text]) => [h('kbd', {}, key), h('span', {}, text)])))));

addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.close();
});
