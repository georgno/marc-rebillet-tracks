/**
 * youtube.mjs - thin wrapper around the yt-dlp CLI (must be on PATH).
 */
import { spawn } from 'node:child_process';

export const CHANNEL_URL = 'https://www.youtube.com/@marcrebillet';
export const MIN_DURATION_SEC = 600; // 10 minutes: drops Shorts and clips
export const MAX_COMMENTS = 200;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Extra args from the environment, e.g. YTDLP_ARGS="--cookies-from-browser firefox". */
const extraArgs = () => (process.env.YTDLP_ARGS ? process.env.YTDLP_ARGS.split(/\s+/).filter(Boolean) : []);

/** Run yt-dlp and parse its JSON output. */
export function ytdlpJson(args, { timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('yt-dlp', [...extraArgs(), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    child.on('error', (e) =>
      reject(e.code === 'ENOENT' ? new Error('yt-dlp not found on PATH (sudo pacman -S yt-dlp deno)') : e),
    );
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const msg = err.split('\n').filter((l) => l.includes('ERROR')).pop() || err.trim().split('\n').pop();
        return reject(new Error(`yt-dlp exited ${code}: ${msg || 'no output'}`));
      }
      try {
        resolve(JSON.parse(Buffer.concat(out).toString('utf8')));
      } catch (e) {
        reject(new Error(`yt-dlp returned invalid JSON: ${e.message}`));
      }
    });
  });
}

/**
 * List eligible videos from the channel's Live and Videos tabs, merged by id:
 * at least MIN_DURATION_SEC long, not upcoming and not currently live.
 * Returns [{ id, title, duration }] in channel order (newest first).
 */
export async function discoverVideos({ delayMs = 2000 } = {}) {
  const seen = new Map();
  for (const tab of ['streams', 'videos']) {
    const list = await ytdlpJson(['--flat-playlist', '-J', `${CHANNEL_URL}/${tab}`]);
    for (const e of list.entries || []) {
      if (!e?.id || seen.has(e.id)) continue;
      if (e.live_status === 'is_upcoming' || e.live_status === 'is_live') continue;
      if (!Number.isFinite(e.duration) || e.duration < MIN_DURATION_SEC) continue;
      seen.set(e.id, { id: e.id, title: e.title, duration: e.duration });
    }
    await sleep(delayMs);
  }
  return [...seen.values()];
}

/** Fetch one video's metadata plus its top MAX_COMMENTS top-level comments. */
export async function fetchVideo(id) {
  const info = await ytdlpJson([
    '--skip-download',
    '--no-warnings',
    '--write-comments',
    '--extractor-args',
    `youtube:comment_sort=top;max_comments=${MAX_COMMENTS},all,0`,
    '-J',
    `https://www.youtube.com/watch?v=${id}`,
  ]);
  return trimInfo(info);
}

/**
 * The sharpest storyboard (seek-bar preview sprite sheets), or null.
 * url contains "$M" where the sheet number goes; each sheet is cols x rows
 * frames of w x h px, one frame every 1/fps seconds.
 */
export function pickStoryboard(formats = []) {
  const sb = formats
    .filter((f) => f.format_note === 'storyboard' && f.url?.includes('$M') && f.columns && f.rows && f.fps)
    .sort((a, b) => b.width - a.width)[0];
  if (!sb) return null;
  return { url: sb.url, w: sb.width, h: sb.height, cols: sb.columns, rows: sb.rows, fps: sb.fps };
}

/**
 * The "Most replayed" graph as evenly spaced values (0..1), or null when
 * YouTube shows none (too few views). Segment i covers
 * [i, i + 1] x duration / values.length.
 */
export function pickHeatmap(heatmap) {
  if (!Array.isArray(heatmap) || heatmap.length < 2) return null;
  return heatmap
    .slice()
    .sort((a, b) => a.start_time - b.start_time)
    .map((p) => Math.round(Math.min(1, Math.max(0, p.value)) * 1000) / 1000);
}

/** Keep only what the parser needs, so the cache stays small. */
export function trimInfo(info) {
  return {
    id: info.id,
    title: info.title,
    description: info.description || '',
    duration: info.duration,
    upload_date: info.upload_date,
    release_date: info.release_date,
    live_status: info.live_status,
    storyboard: pickStoryboard(info.formats),
    heatmap: pickHeatmap(info.heatmap),
    chapters: (info.chapters || []).map((c) => ({ start_time: c.start_time, end_time: c.end_time, title: c.title })),
    comments: (info.comments || []).map((c) => ({
      id: c.id,
      parent: c.parent,
      author: c.author,
      author_is_uploader: !!c.author_is_uploader,
      like_count: c.like_count || 0,
      text: c.text || '',
    })),
    fetchedAt: new Date().toISOString(),
  };
}
