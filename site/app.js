/**
 * app.js - loads data/tracks.json and renders the catalog.
 * All text from the dataset goes in through textContent (titles are user-written).
 */

const CHUNK = 200; // rows (or 20 stream cards) per render step
const $ = (id) => document.getElementById(id);

/** Tiny element helper: h('a', { href, class: 'x' }, 'text', child). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const fmtTime = (sec) => {
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};
const fmtNum = (n) => n.toLocaleString('en-US');
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const watchUrl = (id, t) => `https://www.youtube.com/watch?v=${id}${t !== undefined ? `&t=${t}s` : ''}`;

// ─── thumbnails (loaded from YouTube, never stored) ─────────────────────────
const videoThumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** A plain video thumbnail <img> (fills its box). */
function coverImg(id) {
  return h('img', { class: 'cover-img', src: videoThumb(id), alt: '', loading: 'lazy', decoding: 'async' });
}

/**
 * The storyboard frame shown at second t: one cell of a sprite sheet, cropped
 * by a small box. Falls back to the video thumbnail if the sheet won't load
 * (no storyboard, or YouTube no longer accepts the signed URL).
 */
function frameThumb(video, t) {
  const box = h('span', { class: 'track-thumb', 'aria-hidden': 'true' });
  const sb = video.storyboard;
  if (!sb) {
    box.append(coverImg(video.id));
    return box;
  }
  const perSheet = sb.cols * sb.rows;
  const last = video.durationSec ? Math.max(0, Math.floor(video.durationSec * sb.fps) - 1) : Infinity;
  // A frame every ~10 s: take the one just after the start, it's more likely to show the track.
  const idx = Math.min(Math.floor((t + 5) * sb.fps), last);
  const cell = idx % perSheet;
  const img = h('img', {
    class: 'track-thumb-sheet',
    src: sb.url.replace('$M', Math.floor(idx / perSheet)),
    alt: '',
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
    style: `--cols:${sb.cols};--rows:${sb.rows};--col:${cell % sb.cols};--row:${Math.floor(cell / sb.cols)}`,
  });
  img.addEventListener('error', () => img.replaceWith(coverImg(video.id)), { once: true });
  box.append(img);
  return box;
}

// ─── most replayed (YouTube's heatmap) ──────────────────────────────────────
/**
 * Id of the track whose part of the stream was replayed most, or null.
 * Segment i of n covers [i, i + 1] x duration / n. The first segment is left
 * out: it is always high because everyone starts there.
 */
function hottestTrackId(v) {
  const hm = v.heatmap;
  if (!hm || !v.durationSec || v.tracks.length < 2) return null;
  const seg = v.durationSec / hm.length;
  let best = null;
  let bestScore = -1;
  for (const t of v.tracks) {
    const end = t.endSec ?? v.durationSec;
    let score = -1;
    for (let i = 1; i < hm.length; i++) {
      const mid = (i + 0.5) * seg;
      if (mid >= t.startSec && mid < end) score = Math.max(score, hm[i]);
    }
    // A track shorter than one segment: use the segment it starts in.
    if (score < 0) {
      const i = Math.floor(t.startSec / seg);
      if (i >= 1 && i < hm.length) score = hm[i];
    }
    if (score > bestScore) [best, bestScore] = [t.id, score];
  }
  return bestScore > 0 ? best : null;
}

/** The flame shown on a stream's most replayed track. */
function flame() {
  return h(
    'span',
    { class: 'flame', title: 'Most replayed track of this stream' },
    h('i', { class: 'fa-solid fa-fire', 'aria-hidden': 'true' }),
    h('span', { class: 'visually-hidden' }, 'Most replayed: '),
  );
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Heat bar: the replay graph across the stream, with track boundaries. */
function heatBar(v, hot) {
  const hm = v.heatmap;
  if (!hm || !v.durationSec) return null;
  const n = hm.length;
  const x = (sec) => (sec / v.durationSec) * n;
  const g = svg('svg', { class: 'heat-graph', viewBox: `0 0 ${n} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const hotTrack = v.tracks.find((t) => t.id === hot);
  if (hotTrack) {
    const x0 = x(hotTrack.startSec);
    g.append(svg('rect', { class: 'heat-hot', x: x0, y: 0, width: x(hotTrack.endSec ?? v.durationSec) - x0, height: 100 }));
  }
  const pts = hm.map((val, i) => `${i + 0.5},${(100 - val * 92).toFixed(1)}`);
  g.append(svg('path', { class: 'heat-area', d: `M0,100 L0,${pts[0].split(',')[1]} L${pts.join(' L')} L${n},${pts.at(-1).split(',')[1]} L${n},100 Z` }));
  for (const t of v.tracks.slice(1)) {
    g.append(svg('line', { class: 'heat-cut', x1: x(t.startSec), x2: x(t.startSec), y1: 0, y2: 100 }));
  }
  return h(
    'figure',
    { class: 'heat' },
    g,
    h(
      'figcaption',
      {},
      h('span', {}, 'Most replayed'),
      hotTrack && h('span', { class: 'heat-peak' }, h('i', { class: 'fa-solid fa-fire', 'aria-hidden': 'true' }), ' ', hotTrack.title),
    ),
  );
}

// ─── state ──────────────────────────────────────────────────────────────────
let data = null;
let allTracks = []; // flat: { ...track, video, key }
let hottest = new Map(); // video id -> most replayed track id
let tracksByVideo = new Map(); // video id -> the same enriched tracks, in stream order
const state = { q: '', view: 'tracks' };
let pending = []; // nodes (or node factories) still to render
let target = null; // container they go into

// ─── rendering ──────────────────────────────────────────────────────────────
function trackRow(t, { withStream }) {
  const dur = t.endSec !== null ? fmtTime(t.endSec - t.startSec) : '–';
  return h(
    'li',
    { value: withStream ? null : t.n },
    h(
      'a',
      { class: 'track', href: watchUrl(t.video.id, t.startSec), target: '_blank', rel: 'noopener' },
      frameThumb(t.video, t.startSec),
      !withStream && h('span', { class: 'track-num', 'aria-hidden': 'true' }, t.n),
      h('span', { class: 'track-title' }, t.hot && flame(), t.title),
      withStream &&
        h(
          'span',
          { class: 'track-stream' },
          t.video.title,
          t.video.publishedAt && ` · ${t.video.publishedAt}`,
          // Plain text here: the row is already a link, links can't nest.
          t.video.source?.kind === 'comment' && h('span', { class: 'track-credit' }, ` · timestamps by ${t.video.source.author || 'a viewer'}`),
        ),
      h('span', { class: 'track-dur', 'aria-label': `Duration ${dur}` }, dur),
    ),
  );
}

function attribution(v) {
  const s = v.source;
  if (!s) return null;
  if (s.kind === 'comment') {
    return h(
      'p',
      { class: 'credit' },
      'Timestamps compiled by ',
      h(
        'a',
        { href: `${watchUrl(v.id)}&lc=${s.commentId}`, target: '_blank', rel: 'noopener', title: 'Open their comment on YouTube' },
        s.author || 'a viewer',
      ),
      ' — thank you!',
    );
  }
  const text = { description: 'Timestamps from the video description', chapters: 'Timestamps from the video chapters', curated: 'Track list curated by hand' };
  return h('p', { class: 'credit' }, text[s.kind] || '');
}

function streamCard(v, tracks) {
  const count = v.status === 'ok' ? `${tracks.length} track${tracks.length === 1 ? '' : 's'}` : null;
  const link = { href: watchUrl(v.id), target: '_blank', rel: 'noopener' };
  return h(
    'kakao-card',
    { class: 'stream', 'no-glow': true },
    h('h2', { slot: 'header', class: 'stream-title' }, h('a', link, v.title)),
    h(
      'div',
      { class: 'stream-head' },
      // Same target as the title link: kept out of the tab order and the accessibility tree.
      h('a', { ...link, class: 'stream-thumb', tabindex: '-1', 'aria-hidden': 'true' }, coverImg(v.id)),
      h(
        'div',
        { class: 'stream-info' },
        h(
          'div',
          { class: 'stream-meta' },
          v.publishedAt && h('span', {}, v.publishedAt),
          v.durationSec && h('span', {}, fmtTime(v.durationSec)),
          count && h('kakao-badge', { tone: 'primary' }, count),
          v.status === 'no-tracklist' && h('kakao-badge', { outline: true }, 'No track list yet'),
          v.status === 'fetch-error' && h('kakao-badge', { tone: 'danger' }, 'Could not load'),
        ),
        attribution(v),
      ),
    ),
    heatBar(v, hottest.get(v.id)),
    tracks.length > 0 && h('ol', { class: 'track-list compact' }, tracks.map((t) => trackRow(t, { withStream: false }))),
  );
}

function renderMore() {
  if (!target || pending.length === 0) return;
  const step = state.view === 'streams' ? 20 : CHUNK;
  const frag = document.createDocumentFragment();
  for (const make of pending.splice(0, step)) frag.append(make());
  target.append(frag);
  // The observer only fires on changes: keep filling while the end is still near.
  requestAnimationFrame(() => {
    if (pending.length && $('sentinel').getBoundingClientRect().top < innerHeight + 800) renderMore();
  });
}

function render() {
  const q = norm(state.q.trim());
  const match = (t) => !q || t.key.includes(q);

  $('track-list').replaceChildren();
  $('stream-list').replaceChildren();

  let shown = 0;
  if (state.view === 'tracks') {
    const rows = allTracks.filter(match);
    shown = rows.length;
    pending = rows.map((t) => () => trackRow(t, { withStream: true }));
    target = $('track-list');
    $('result-count').textContent = q ? `${fmtNum(shown)} of ${fmtNum(allTracks.length)} tracks` : `${fmtNum(shown)} tracks`;
  } else {
    const groups = [];
    for (const v of data.videos) {
      const tracks = (tracksByVideo.get(v.id) || []).filter(match);
      if (q && tracks.length === 0) continue;
      groups.push([v, tracks]);
      shown += tracks.length;
    }
    pending = groups.map(([v, tracks]) => () => streamCard(v, tracks));
    target = $('stream-list');
    $('result-count').textContent = `${fmtNum(groups.length)} stream${groups.length === 1 ? '' : 's'} · ${fmtNum(shown)} tracks`;
    shown = groups.length;
  }
  $('empty').hidden = shown > 0;
  renderMore();
}

// ─── state <-> URL ──────────────────────────────────────────────────────────
function readUrl() {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.view = p.get('view') === 'streams' ? 'streams' : 'tracks';
}
function writeUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.view !== 'tracks') p.set('view', state.view);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

// ─── boot ───────────────────────────────────────────────────────────────────
async function load() {
  const url = document.querySelector('meta[name="tracks-data"]').content;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  data = await res.json();
  hottest = new Map(data.videos.map((v) => [v.id, hottestTrackId(v)]));
  allTracks = data.videos.flatMap((v) =>
    v.tracks.map((t, i) => ({ ...t, n: i + 1, hot: t.id === hottest.get(v.id), video: v, key: norm(`${t.title} ${v.title}`) })),
  );
  tracksByVideo = new Map(data.videos.map((v) => [v.id, []]));
  for (const t of allTracks) tracksByVideo.get(t.video.id).push(t);
  const withTracks = data.videos.filter((v) => v.tracks.length).length;
  $('fact-tracks').textContent = fmtNum(allTracks.length);
  $('fact-streams').textContent = fmtNum(withTracks);
  $('fact-updated').textContent = data.generatedAt.slice(0, 10);
}

function wire() {
  readUrl();
  const search = $('search');
  const tabs = $('view-tabs');
  search.value = state.q;

  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = search.value;
      writeUrl();
      render();
    }, 100);
  });
  tabs.addEventListener('tab-change', (e) => {
    state.view = e.detail.controls === 'panel-streams' ? 'streams' : 'tracks';
    writeUrl();
    render();
  });
  if (state.view === 'streams') customElements.whenDefined('kakao-tabs').then(() => tabs.select('panel-streams'));

  new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && renderMore(), {
    rootMargin: '800px 0px',
  }).observe($('sentinel'));
}

const ready = load()
  .then(() => {
    wire();
    render();
  })
  .catch((err) => {
    $('empty').hidden = false;
    $('empty').textContent = err.message;
    console.error(err);
  });
window.kakaoCloak?.wait?.(ready);
