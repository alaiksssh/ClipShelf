import { call } from './dom.js';
import { createActions } from './actions.js';
import { Library } from './library.js';
import { Editor } from './editor.js';
import { Viewer, watchable } from './viewer.js';
import { applyTheme } from './themes.js';
import { openWelcome } from './welcome.js';
import { installTooltips } from './tooltip.js';
import { createStatus } from './status.js';
import { openPalette } from './palette.js';
import { openNews } from './news.js';
import { announceUpdate } from './update.js';
import { setShortcuts } from './keys.js';

const listeners = new Set();

const app = {
  state: { clips: [], folders: [], exportDir: '', scanned: false },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  clip(id) {
    return this.state.clips.find((clip) => clip.id === id);
  },

  /**
   * A double-click shows the clip in the viewer, over the library, playing at once. `order` is the list
   * its arrows go through; `shuffled` marks a random queue.
   */
  watchClip(id, order, options = {}) {
    const clip = this.clip(id);
    if (!watchable(clip)) return;
    library.stopPreview();
    viewer.open(clip, order, options);
  },

  /** Back from the viewer: the card of the clip seen last has the focus, unless the editor took over. */
  closeViewer() {
    if (!editor.clip) library.focusCard(viewer.lastId);
  },

  /** The editor takes the place of the library (Edit, E, the menu of a clip), playing at once. */
  editClip(id, order = [id]) {
    const clip = this.clip(id);
    if (!clip || clip.busy || clip.broken) return;
    if (viewer.on) viewer.close();
    library.hide();
    editor.open(clip, order, { play: true });
  },

  closeClip() {
    editor.close();
    app.status.set('hint', '');
    library.show();
  },
};

app.actions = createActions(app);
app.status = createStatus(app, document.querySelector('#status'));
const library = new Library(document.querySelector('#library'), app);
const editor = new Editor(document.querySelector('#editor'), app);
const viewer = new Viewer(document.querySelector('#viewer'), app);
// For the command palette, which reaches them all.
app.library = library;
app.editor = editor;
app.viewer = viewer;

function receive(state) {
  if (state.theme !== app.state.theme || state.accent !== app.state.accent) applyTheme(state.theme, state.accent);
  setShortcuts(state.shortcuts);
  app.state = state;
  for (const listener of [...listeners]) listener();
  announceUpdate(app);
}

installTooltips();
window.bridge.onChanged(receive);
const initial = await call('state');
if (initial.ok) receive(initial.value);
// Over the library, which fills in behind it while the clips are read.
if (initial.ok && initial.value.welcome) openWelcome(app);
else if (initial.ok && initial.value.news) openNews(initial.value.news);

addEventListener('keydown', (event) => {
  // The viewer covers the library: its keys go to it, except while a menu or a window is open over it.
  if (viewer.on) {
    if (!document.querySelector('dialog[open], .menu')) viewer.key(event);
    return;
  }
  // F11 shows the clip open in the editor alone over the screen, or leaves it. Only clips go full screen.
  if (event.key === 'F11' && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    if (editor.clip && !document.querySelector('dialog[open]')) editor.setVideoOnly(!editor.videoOnly);
    return;
  }
  if (document.querySelector('dialog[open], .menu')) return;
  if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openPalette(app);
    return;
  }
  if (editor.clip) editor.key(event);
  else library.key(event);
});

// A file dropped on the window must not replace the app.
for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault());
addEventListener('beforeunload', () => editor.flush());
