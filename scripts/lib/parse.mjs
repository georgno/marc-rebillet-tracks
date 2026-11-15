/**
 * parse.mjs - pure functions that turn timestamp lists into tracks.
 *
 * No I/O here: everything is unit-tested in test/parse.test.mjs.
 */

/** Minimum number of valid timestamp lines a candidate needs to be used. */
export const MIN_LINES = 3;

// H:MM:SS, MM:SS or M:SS, not glued to other digits or digit-colon pairs ("3:15:" still matches).
const TS = /(?<!\d|\d:)(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d|:\d)/g;

// Text right after a time that makes it a time of day: am/pm, a.m., "p", EST…
const CLOCK = /^(?:\s?[ap]\.?m\b\.?|[ap](?![a-z])|\s?(?:[ecmp][sd]t|utc|gmt)\b)/i; // bare a/p only when glued on ("1:29p")

// Characters stripped from the start and end of a title.
const EDGE = /^[\s\-–—|:•·*>~=_.,;]+|[\s\-–—|:•·*>~=_.,;]+$/g;

/** Seconds for one regex match, or null if the parts are out of range. */
function matchToSeconds(m) {
  const h = m[1] === undefined ? 0 : Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  if (s > 59) return null;
  if (m[1] !== undefined && min > 59) return null;
  return h * 3600 + min * 60 + s;
}

/** Clean what is left of a line once its timestamps are removed. */
export function cleanTitle(text) {
  let t = text.replace(/\s+/g, ' ');
  // Strip list markers, separators and leading numbering ("1.", "#1", "1)").
  for (let i = 0; i < 3; i++) {
    t = t.replace(EDGE, '');
    t = t.replace(/^(?:#?\d{1,3}[.)]|#\d{1,3})\s+/, '');
    t = t.replace(/^(?:\(\s*\)|\[\s*\])\s*|\s*(?:\(\s*\)|\[\s*\])$/g, ''); // empty brackets left by a removed timestamp
  }
  // Unwrap a title fully enclosed in quotes (brackets inside are fine) …
  const quoted = t.match(/^["“”«‘’'](.*)["“”»‘’']$/);
  if (quoted && !/["“”«»]/.test(quoted[1])) t = quoted[1].trim();
  // … or fully enclosed in one pair of brackets.
  const bracketed = t.match(/^[(\[](.*)[)\]]$/);
  if (bracketed && !/[()\[\]]/.test(bracketed[1])) t = bracketed[1].trim();
  return t.trim();
}

/**
 * Parse one line. Returns { startSec, title } or null.
 * A line counts when it has exactly one timestamp, or when its first
 * timestamp leads the line (ranges like "12:00 - 15:30 Song").
 */
export function parseLine(line) {
  // Clock times ("5:09 pm EST", "1:29p") are not video timestamps: people use
  // them to tell a story of their day, not to mark the stream.
  const matches = [...line.matchAll(TS)].filter((m) => !CLOCK.test(line.slice(m.index + m[0].length)));
  if (matches.length === 0) return null;
  const first = matches[0];
  const leading = cleanTitle(line.slice(0, first.index)) === '';
  if (matches.length > 1 && !leading) return null;
  const startSec = matchToSeconds(first);
  if (startSec === null) return null;
  const title = cleanTitle(line.replace(TS, ' ')) || 'Untitled';
  return { startSec, title };
}

/** Parse every line of a text block. */
export function parseText(text) {
  if (!text) return [];
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const t = parseLine(line);
    if (t) out.push(t);
  }
  return out;
}

/**
 * Sort, drop out-of-range starts, merge duplicate starts (first title wins)
 * and derive end times. durationSec may be null (no range check, last track
 * gets endSec null).
 */
export function normalizeTracks(raw, durationSec) {
  const hasDur = Number.isFinite(durationSec) && durationSec > 0;
  const inRange = raw.filter((t) => t.startSec >= 0 && (!hasDur || t.startSec < durationSec));
  // Stable sort keeps the first-written title first among equal starts.
  const sorted = inRange.map((t, i) => ({ ...t, i })).sort((a, b) => a.startSec - b.startSec || a.i - b.i);
  const unique = [];
  for (const t of sorted) {
    if (unique.length && unique[unique.length - 1].startSec === t.startSec) continue;
    unique.push({ startSec: t.startSec, title: t.title });
  }
  return unique.map((t, i) => ({
    startSec: t.startSec,
    endSec: i + 1 < unique.length ? unique[i + 1].startSec : hasDur ? durationSec : null,
    title: t.title,
  }));
}

const KIND_RANK = { description: 0, chapters: 1, comment: 2 };

/** Ordering for equal scores: description, uploader comment, likes (chapters never compete, see selectSource). */
function tieBreak(a, b) {
  const ka = KIND_RANK[a.kind];
  const kb = KIND_RANK[b.kind];
  if (ka !== kb) return ka - kb;
  if (a.kind === 'comment') {
    if (!!a.isUploader !== !!b.isUploader) return a.isUploader ? -1 : 1;
    return (b.likes || 0) - (a.likes || 0);
  }
  return 0;
}

/**
 * Build candidates from a yt-dlp info object.
 * Each candidate: { kind, tracks, author?, commentId?, likes?, isUploader? }
 */
export function candidatesFromInfo(info) {
  const dur = info.duration;
  const cands = [];
  cands.push({ kind: 'description', tracks: normalizeTracks(parseText(info.description), dur) });
  if (Array.isArray(info.chapters) && info.chapters.length) {
    const raw = info.chapters.map((c) => ({
      startSec: Math.round(c.start_time),
      title: cleanTitle(String(c.title || '')) || 'Untitled',
    }));
    cands.push({ kind: 'chapters', tracks: normalizeTracks(raw, dur) });
  }
  for (const c of info.comments || []) {
    if (c.parent && c.parent !== 'root') continue; // top-level only
    cands.push({
      kind: 'comment',
      tracks: normalizeTracks(parseText(c.text), dur),
      author: c.author || null,
      commentId: c.id,
      likes: c.like_count || 0,
      isUploader: !!c.author_is_uploader,
    });
  }
  return cands;
}

/**
 * Pick the primary source. Returns { best, runnerUp } where best is null when
 * no candidate reaches MIN_LINES. runnerUp is the next eligible candidate
 * (used to flag close calls for manual review).
 */
export function selectSource(candidates) {
  const rank = (list) =>
    list.filter((c) => c.tracks.length >= MIN_LINES).sort((a, b) => b.tracks.length - a.tracks.length || tieBreak(a, b));
  // Chapters are a fallback only: creator-written ones repeat the description
  // (scored on its own), and YouTube's automatic ones describe the talk, not songs.
  const primary = rank(candidates.filter((c) => c.kind !== 'chapters'));
  const pool = primary.length ? primary : rank(candidates.filter((c) => c.kind === 'chapters'));
  return { best: pool[0] || null, runnerUp: pool[1] || null };
}

/** "H:MM:SS" / "M:SS" for display and tests. */
export function formatTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
