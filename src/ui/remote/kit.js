// What every part of the phone page uses: texts, elements, icons, calls to the PC, sheets that slide
// up from the bottom, and the back button of the phone, which closes what was opened last.
import { translator } from '../../shared/i18n.mjs';
import { themeColors } from '../../shared/themes.mjs';
import { ICONS, VIEWBOX } from '../js/icons.js';

// The language is the PC's, known only once the page asked it (phone.js): texts are built after.
export let t = (key) => key;
export let words = translator('en');

export function setLanguage(id) {
  words = translator(id);
  ({ t } = words);
  document.documentElement.lang = words.language;
}

/** The colours of the PC's theme, and the bar of the phone's browser in the background colour. */
export function applyTheme(theme, accent) {
  // "Auto" follows the phone, light or dark.
  const chosen = themeColors(theme, accent, { dark: matchMedia('(prefers-color-scheme: dark)').matches });
  const root = document.documentElement;
  for (const [name, value] of Object.entries(chosen.colors)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = chosen.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chosen.colors.bg);
}

/** Builds an element. Children given as strings become text, so file names can't inject HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') for (const [name, v] of Object.entries(value)) el.style.setProperty(name, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' || key === 'checked') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

/**
 * The children worth adding. The DOM's own append and replaceChildren would write `false` or `null`
 * as text, so lists with parts shown only sometimes go through here first.
 */
export const shown = (...children) => children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== '');

const SVG = 'http://www.w3.org/2000/svg';

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', VIEWBOX);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

/** A button with an icon, a label, or both. Without a label, `title` names it for screen readers. */
export function button({ icon: name, label, title, class: extra = '', ...props }) {
  return h('button', {
    type: 'button',
    class: `btn ${label ? '' : 'square'} ${extra}`,
    'aria-label': label ? null : title,
    title,
    ...props,
  }, name && icon(name), label && h('span', {}, label));
}

export function toast(message, kind = '') {
  const el = h('div', { class: `toast ${kind}` }, message);
  document.querySelector('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000);
}

let onUnpaired = () => {};
/** What to do when HubStation no longer knows this phone: go to its pairing page. */
export function whenUnpaired(fn) {
  onUnpaired = fn;
}

/** A change asked to the PC: { ok, value } or { ok: false, error }. */
export async function api(name, body = {}) {
  try {
    const response = await fetch(`api/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shelf': '1' },
      body: JSON.stringify(body),
    });
    if (response.status === 401) {
      onUnpaired();
      return { ok: false, error: t('remote.notPaired') };
    }
    const data = await response.json();
    return 'error' in data ? { ok: false, error: data.error } : { ok: true, value: data.value };
  } catch {
    return { ok: false, error: t('phone.offline') };
  }
}

/** The same, with the error shown when there is one. */
export async function act(name, body) {
  const result = await api(name, body);
  if (!result.ok) toast(result.error, 'error');
  return result;
}

// The back button of the phone closes the last sheet or viewer opened, instead of leaving the page.
// One entry of the history stands for "something is open", whatever the number: history.back() is
// late while pushState is not, so an entry per layer gets out of step when a sheet closes and the
// next opens at once, and the back button then leaves the page.
const layers = [];
let armed = false;
let ignoredPops = 0;

function arm() {
  if (armed) return;
  history.pushState({ shelf: true }, '');
  armed = true;
}

/** Something opened over the page; `close` hides it. Returns a function that closes it from code. */
export function pushLayer(close) {
  layers.push(close);
  arm();
  return () => {
    const at = layers.indexOf(close);
    if (at < 0) return;
    layers.splice(at, 1);
    close();
    if (!layers.length && armed) {
      armed = false;
      ignoredPops += 1;
      history.back();
    }
  };
}

window.addEventListener('popstate', () => {
  if (ignoredPops > 0) {
    ignoredPops -= 1;
    return;
  }
  armed = false;
  layers.pop()?.();
  // Something is still open: the next back closes it too.
  if (layers.length) arm();
});

/**
 * A sheet that slides up from the bottom, over a dimmed page. Returns { body, close }; `onClose`
 * runs however it closes (back button, the dim, the cross, or code).
 */
export function openSheet({ title, onClose = () => {}, className = '' }) {
  const body = h('div', { class: 'sheet-body' });
  let close;
  const layer = h('div', { class: `sheet-layer ${className}` },
    h('div', { class: 'sheet-dim', onClick: () => close() }),
    h('section', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', { class: 'sheet-head' },
        h('h2', {}, title),
        button({ icon: 'close', title: t('common.close'), class: 'ghost', onClick: () => close() })),
      body));
  document.body.append(layer);
  requestAnimationFrame(() => layer.classList.add('open'));
  close = pushLayer(() => {
    layer.remove();
    onClose();
  });
  return { body, close, layer };
}

// An iPhone's keypad covers the bottom of the page without making the page shorter: what is left in
// sight is the "visual viewport". --keypad is the height the keypad hides, and the sheets stand on top
// of it (the CSS of .sheet-layer), so a field and its buttons are never behind the keypad.
if (window.visualViewport) {
  const keypad = () => {
    const hidden = Math.max(0, window.innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--keypad', `${Math.round(hidden)}px`);
  };
  visualViewport.addEventListener('resize', keypad);
  visualViewport.addEventListener('scroll', keypad);
}

/** A row of a sheet: an icon, a label, maybe a detail, and what a tap does. */
export function row({ icon: name, label, detail, onClick, class: extra = '', after = null, ...props }) {
  return h('button', { type: 'button', class: `row ${extra}`, onClick, ...props },
    name ? icon(name) : h('span', { class: 'row-space' }),
    h('span', { class: 'row-label' }, label, detail && h('small', {}, detail)),
    after);
}

/** Asks for a text. Resolves to the text typed, or null when the sheet is closed. */
export function askText({ title, label, value = '', action, inputMode = 'text', type = 'text', text = '' }) {
  return new Promise((resolve) => {
    let result = null;
    const sheet = openSheet({ title, onClose: () => resolve(result) });
    const input = h('input', { class: 'field', type, value, 'aria-label': label, placeholder: label, inputmode: inputMode, autocomplete: 'off' });
    const submit = (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;
      result = input.value;
      sheet.close();
    };
    sheet.body.append(h('form', { class: 'ask', onSubmit: submit },
      text && h('p', { class: 'sheet-text' }, text),
      input,
      h('div', { class: 'sheet-actions' },
        button({ label: t('common.cancel'), onClick: () => sheet.close() }),
        h('button', { type: 'submit', class: 'btn primary' }, action))));
    // At once, inside the tap that opened the sheet: an iPhone opens its keypad only then.
    input.focus();
    input.select();
  });
}

/** Asks before something that cannot be undone here. Resolves to true or false. */
export function confirmAction({ title, text, action, danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    const sheet = openSheet({ title, onClose: () => resolve(result) });
    sheet.body.append(
      h('p', { class: 'sheet-text' }, text),
      h('div', { class: 'sheet-actions' },
        button({ label: t('common.cancel'), onClick: () => sheet.close() }),
        button({
          label: action,
          class: danger ? 'danger' : 'primary',
          onClick: () => {
            result = true;
            sheet.close();
          },
        })));
  });
}

/** A video's length as m:ss, or h:mm:ss past an hour. */
export function duration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds2 = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds2}` : `${minutes}:${seconds2}`;
}

/** The last part of a path, for Windows paths as the PC gives them. */
export const baseName = (dir) => String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || dir;
export const samePath = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
