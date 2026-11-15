/**
 * dataset.mjs - assemble, override, serialize and validate data/tracks.json.
 * Pure apart from the optional file helpers at the bottom.
 */
import { readFileSync } from 'node:fs';
import { candidatesFromInfo, cleanTitle, normalizeTracks, selectSource } from './parse.mjs';

export const SCHEMA_VERSION = 1;
export const CHANNEL = { handle: '@marcrebillet', url: 'https://www.youtube.com/@marcrebillet' };

export const EMPTY_OVERRIDES = { exclude: [], source: {}, rename: {}, tracks: {} };

/** "20250301" -> "2025-03-01" (or null). */
function ytDate(d) {
  return typeof d === 'string' && /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : null;
}

function withIds(videoId, tracks, rename) {
  return tracks.map((t) => {
    const id = `${videoId}-${t.startSec}`;
    return { id, title: rename[id] ?? t.title, startSec: t.startSec, endSec: t.endSec };
  });
}

/**
 * Build one video entry from a fetched yt-dlp info object.
 * Returns { entry, closeCall } - closeCall is true when the runner-up
 * candidate is within one line of the chosen one (worth a manual look).
 */
export function buildVideoEntry(info, overrides = EMPTY_OVERRIDES) {
  const o = { ...EMPTY_OVERRIDES, ...overrides };
  const base = {
    id: info.id,
    title: info.title,
    publishedAt: ytDate(info.release_date) || ytDate(info.upload_date),
    durationSec: Number.isFinite(info.duration) ? Math.round(info.duration) : null,
    storyboard: info.storyboard || null,
    heatmap: info.heatmap || null,
  };

  // 1. A complete curated track list.
  if (o.tracks[info.id]) {
    const raw = o.tracks[info.id].map((t) => ({ startSec: t.startSec, title: cleanTitle(t.title) || 'Untitled' }));
    const tracks = normalizeTracks(raw, base.durationSec);
    return {
      entry: { ...base, status: 'ok', source: { kind: 'curated' }, tracks: withIds(info.id, tracks, o.rename) },
      closeCall: false,
    };
  }

  const candidates = candidatesFromInfo(info);
  let best;
  let runnerUp = null;

  // 2. A forced source: a comment id, or "description" / "chapters" / "none".
  const forced = o.source[info.id];
  if (forced) {
    best =
      forced === 'none'
        ? null
        : candidates.find((c) => (c.kind === 'comment' ? c.commentId === forced : c.kind === forced)) || null;
    if (best && best.tracks.length === 0) best = null;
  } else {
    ({ best, runnerUp } = selectSource(candidates));
  }

  if (!best) {
    return { entry: { ...base, status: 'no-tracklist', source: null, tracks: [] }, closeCall: false };
  }

  const source = { kind: best.kind };
  if (best.kind === 'comment') {
    source.author = best.author;
    source.commentId = best.commentId;
    source.likes = best.likes;
  }
  return {
    entry: { ...base, status: 'ok', source, tracks: withIds(info.id, best.tracks, o.rename) },
    closeCall: !!runnerUp && best.tracks.length - runnerUp.tracks.length <= 1,
  };
}

/** Entry for a video whose fetch failed (only discovery data is known). */
export function errorEntry(flat) {
  return {
    id: flat.id,
    title: flat.title || flat.id,
    publishedAt: null,
    durationSec: Number.isFinite(flat.duration) ? Math.round(flat.duration) : null,
    storyboard: null,
    heatmap: null,
    status: 'fetch-error',
    source: null,
    tracks: [],
  };
}

/** Assemble the dataset: drop excluded videos, sort newest first. */
export function buildDataset(entries, overrides = EMPTY_OVERRIDES, generatedAt = new Date().toISOString()) {
  const excluded = new Set(overrides.exclude || []);
  const videos = entries
    .filter((e) => !excluded.has(e.id))
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '') || a.id.localeCompare(b.id));
  return { schemaVersion: SCHEMA_VERSION, generatedAt, channel: CHANNEL, videos };
}

// Fixed key order so diffs stay readable and runs are byte-identical.
const ORDER = {
  root: ['schemaVersion', 'generatedAt', 'channel', 'videos'],
  channel: ['handle', 'url'],
  video: ['id', 'title', 'publishedAt', 'durationSec', 'storyboard', 'heatmap', 'status', 'source', 'tracks'],
  storyboard: ['url', 'w', 'h', 'cols', 'rows', 'fps'],
  source: ['kind', 'author', 'commentId', 'likes'],
  track: ['id', 'title', 'startSec', 'endSec'],
};

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

export function serialize(dataset) {
  const ordered = pick(
    {
      ...dataset,
      channel: pick(dataset.channel, ORDER.channel),
      videos: dataset.videos.map((v) =>
        pick(
          {
            ...v,
            storyboard: v.storyboard && pick(v.storyboard, ORDER.storyboard),
            source: v.source && pick(v.source, ORDER.source),
            tracks: v.tracks.map((t) => pick(t, ORDER.track)) },
          ORDER.video,
        ),
      ),
    },
    ORDER.root,
  );
  return JSON.stringify(ordered, null, 2) + '\n';
}

/**
 * Minimal JSON Schema validator: type (incl. arrays of types), required,
 * properties, additionalProperties:false, items, enum, const, minimum,
 * pattern, minLength. Returns a list of error strings (empty = valid).
 */
export function validate(value, schema, path = '$') {
  const errors = [];
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
  if (schema.type) {
    const types = [].concat(schema.type);
    const t = typeOf(value);
    const ok = types.includes(t) || (t === 'integer' && types.includes('number'));
    if (!ok) return [`${path}: expected ${types.join('|')}, got ${t}`];
  }
  if ('const' in schema && value !== schema.const) errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: must be one of ${schema.enum.join(', ')}`);
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path}: must be >= ${schema.minimum}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path}: too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of schema.required || []) if (!(k in value)) errors.push(`${path}: missing ${k}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errors.push(...validate(v, schema.properties[k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property ${k}`);
    }
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((v, i) => errors.push(...validate(v, schema.items, `${path}[${i}]`)));
  }
  return errors;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}
