import test from 'node:test';
import assert from 'node:assert/strict';
import { notesFor, versionNotes, dateOf, longDate, HEADINGS } from '../src/shared/releaseNotes.mjs';

// As GitHub renders the notes that publish.cjs writes.
const HTML = `<h3>Nouveautés</h3>
<ul>
<li>Le plein écran est réservé aux clips.</li>
<li>Kills, morts &amp; repères : une flèche en bas.</li>
</ul>
<h3>What's new</h3>
<ul>
<li>Full screen is for clips <strong>only</strong>.</li>
<li>Kills, deaths &amp; marks: an arrow at the bottom.</li>
</ul>
<p>Première installation : <code>ClipShelf-Setup-1.13.4.exe</code></p>`;

test('the list of the language of the app, as plain text', () => {
  assert.deepEqual(notesFor(HTML, 'fr'), ['Le plein écran est réservé aux clips.', 'Kills, morts & repères : une flèche en bas.']);
  assert.deepEqual(notesFor(HTML, 'en'), ['Full screen is for clips only.', 'Kills, deaths & marks: an arrow at the bottom.']);
});

test('Markdown, as in a file, reads the same', () => {
  const markdown = `### ${HEADINGS.fr}\n- Un\n- Deux\n\n### ${HEADINGS.en}\n- One\n- Two\n\nFirst install: below.`;
  assert.deepEqual(notesFor(markdown, 'en'), ['One', 'Two']);
  assert.deepEqual(notesFor(markdown, 'fr'), ['Un', 'Deux']);
});

test('notes of older releases, in one language without heading, are shown as they are', () => {
  assert.deepEqual(notesFor('<ul><li>Transitions</li><li>Historique</li></ul><p>Première installation</p>', 'en'), ['Transitions', 'Historique']);
  assert.deepEqual(notesFor('- A\n- B', 'fr'), ['A', 'B']);
});

test('several versions at once: the newest is read first', () => {
  const notes = [{ version: '1.13.4', note: `<h3>What's new</h3><ul><li>New</li></ul>` }, { version: '1.13.3', note: '<ul><li>Old</li></ul>' }];
  assert.deepEqual(notesFor(notes, 'en'), ['New']);
});

test('no notes, or nothing readable in them: nothing', () => {
  for (const notes of [null, undefined, '', '<p>Just a line</p>', []]) assert.deepEqual(notesFor(notes, 'fr'), []);
});

test('tags and entities never pass through', () => {
  const [item] = notesFor('<ul><li><img src=x onerror="alert(1)">A &lt;b&gt; &#233;t&#xE9;</li></ul>', 'fr');
  assert.equal(item, 'A <b> été');
});

test('every version skipped has its own news, the newest first, the empty ones left out', () => {
  const notes = [
    { version: '1.14.1', note: `<h3>Nouveautés</h3><ul><li>Neuf</li></ul><h3>What's new</h3><ul><li>New</li></ul>` },
    { version: '1.14.0', note: '<p>No content.</p>' },
    { version: '1.13.7', note: '<ul><li>Old</li></ul>' },
  ];
  assert.deepEqual(versionNotes(notes, 'en'), [{ version: '1.14.1', date: null, items: ['New'] }, { version: '1.13.7', date: null, items: ['Old'] }]);
  assert.deepEqual(versionNotes(notes, 'fr')[0], { version: '1.14.1', date: null, items: ['Neuf'] });
  assert.deepEqual(versionNotes('- A', 'fr'), [{ version: null, date: null, items: ['A'] }]);
  assert.deepEqual(versionNotes(null, 'fr'), []);
});

test('the day of a release, from its "Date:" line, in HTML or Markdown', () => {
  assert.equal(dateOf(`${HTML}<p>Date: 2026-12-06</p>`), '2026-12-06');
  assert.equal(dateOf("### What's new\n- A\n\nDate: 2026-11-29\nFirst install: below."), '2026-11-29');
  assert.equal(versionNotes([{ version: '1.15.4', note: '- A\n\nDate: 2026-12-06' }], 'fr')[0].date, '2026-12-06');
  for (const text of [HTML, '', null, 'Date: 6/12/2026', 'Update: 2026-12-06']) assert.equal(dateOf(text), null);
});

test('a day written out in the language of the app, the same day in every time zone', () => {
  assert.equal(longDate('2026-12-06', 'fr'), '6 décembre 2026');
  assert.equal(longDate('2026-12-06', 'en'), 'December 6, 2026');
  assert.equal(longDate('2026-01-01', 'fr'), '1 janvier 2026');
  for (const day of ['', null, '2026-13-45', 'hier']) assert.equal(longDate(day, 'fr'), '');
});
