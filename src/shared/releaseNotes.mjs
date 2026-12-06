// The news of a downloaded update, read from the notes of its GitHub release. publish.cjs writes one
// list per language under these headings; GitHub gives them back as HTML, a file as Markdown.
export const HEADINGS = { fr: 'Nouveautés', en: "What's new" };

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text of a piece of HTML: no tags, entities decoded, spaces squeezed. */
function plain(html) {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
      if (name[0] === '#') {
        const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** [{ heading, items }] in the order of the notes. Items before any heading have an empty heading. */
function sections(text) {
  const found = [{ heading: '', items: [] }];
  const parts = /<(h\d|li)\b/i.test(text)
    ? [...text.matchAll(/<(h\d)[^>]*>([\s\S]*?)<\/\1>|<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => (m[1] ? { heading: m[2] } : { item: m[3] }))
    : text.split(/\r?\n/).map((line) => {
      const heading = /^\s*#+\s+(.*)$/.exec(line);
      if (heading) return { heading: heading[1] };
      const item = /^\s*[-*]\s+(.*)$/.exec(line);
      return item ? { item: item[1] } : null;
    }).filter(Boolean);
  for (const part of parts) {
    if (part.heading !== undefined) found.push({ heading: plain(part.heading), items: [] });
    else {
      const item = plain(part.item);
      if (item) found.at(-1).items.push(item);
    }
  }
  return found.filter((section) => section.items.length);
}

/** The news of one release in `language`: the list under its heading, else the first list, else none. */
function itemsOf(text, language) {
  const found = sections(String(text || ''));
  const heading = HEADINGS[language];
  const mine = found.find((section) => heading && section.heading.toLowerCase().includes(heading.toLowerCase()));
  return (mine || found[0])?.items ?? [];
}

/**
 * The day a release came out, as YYYY-MM-DD, from the line "Date: 2026-12-06" that publish.cjs
 * writes in its notes; null for notes without one.
 */
export function dateOf(text) {
  // Tags become spaces here, so the line stays a word of its own after the paragraph before it.
  return /\bDate\s*:\s*(\d{4}-\d{2}-\d{2})\b/.exec(plain(String(text || '').replace(/<[^>]*>/g, ' ')))?.[1] ?? null;
}

/** A YYYY-MM-DD day written out in `language` ("6 décembre 2026", "December 6, 2026"); '' if unreadable. */
export function longDate(day, language) {
  // Noon, so the day stays the same in every time zone.
  const date = new Date(`${day}T12:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/**
 * The news of every version since the one running, the newest first: [{ version, date, items }].
 * `notes` is what electron-updater gives: a string for one release (its version is then null), or
 * with fullChangelog a list of { version, note }. Versions with nothing readable are left out.
 */
export function versionNotes(notes, language) {
  const list = Array.isArray(notes) ? notes : [{ version: null, note: notes }];
  return list
    .map((release) => ({ version: release?.version ?? null, date: dateOf(release?.note), items: itemsOf(release?.note, language) }))
    .filter((release) => release.items.length);
}

/** The news of the newest version only. */
export function notesFor(notes, language) {
  return Array.isArray(notes) ? itemsOf(notes[0]?.note, language) : itemsOf(notes, language);
}
