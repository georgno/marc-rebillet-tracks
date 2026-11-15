#!/usr/bin/env node
/**
 * scrape.mjs - harvest timestamp lists from the channel into data/tracks.json.
 *
 *   npm run scrape                       discover + fetch new videos, rebuild dataset
 *   npm run scrape -- --limit 3          only the 3 newest eligible videos
 *   npm run scrape -- --only <videoId>   refetch just one video, rebuild dataset from cache
 *   npm run scrape -- --refresh-days 14  also refetch comments of videos from the last 14 days
 *   npm run scrape -- --offline          rebuild data/tracks.json from .cache only
 *   npm run scrape -- --delay 3          seconds between YouTube requests (default 2)
 *
 * Raw fetches live in .cache/ (gitignored); an interrupted run resumes there.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { discoverVideos, fetchVideo, sleep } from './lib/youtube.mjs';
import { buildVideoEntry, buildDataset, errorEntry, serialize, validate, readJson, EMPTY_OVERRIDES } from './lib/dataset.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const CACHE = join(ROOT, '.cache');
const VIDEO_CACHE = join(CACHE, 'videos');
const DISCOVERY = join(CACHE, 'discovery.json');
const OUT = join(ROOT, 'data', 'tracks.json');

function parseArgs(argv) {
  const opts = { limit: Infinity, only: null, offline: false, refreshDays: 0, delay: 2 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--limit') opts.limit = Number(next());
    else if (a === '--only') opts.only = next();
    else if (a === '--offline') opts.offline = true;
    else if (a === '--refresh-days') opts.refreshDays = Number(next());
    else if (a === '--delay') opts.delay = Number(next());
    else throw new Error(`Unknown option ${a}`);
  }
  return opts;
}

const writeJsonAtomic = (path, data) => {
  writeFileSync(path + '.tmp', typeof data === 'string' ? data : JSON.stringify(data));
  renameSync(path + '.tmp', path);
};
const cachePath = (id) => join(VIDEO_CACHE, `${id}.json`);
const readCached = (id) => (existsSync(cachePath(id)) ? JSON.parse(readFileSync(cachePath(id), 'utf8')) : null);

function isRecent(info, days) {
  if (!days || !info?.upload_date) return false;
  const d = info.release_date || info.upload_date;
  const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  return Date.now() - t < days * 86400_000;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(VIDEO_CACHE, { recursive: true });
  const overrides = existsSync(join(ROOT, 'data', 'overrides.json'))
    ? { ...EMPTY_OVERRIDES, ...readJson(join(ROOT, 'data', 'overrides.json')) }
    : EMPTY_OVERRIDES;
  const delayMs = opts.delay * 1000;

  // 1. Discovery
  let videos;
  if (opts.only) {
    videos = [{ id: opts.only, title: opts.only, duration: null }];
  } else if (opts.offline) {
    if (!existsSync(DISCOVERY)) throw new Error('No .cache/discovery.json yet: run once without --offline.');
    videos = JSON.parse(readFileSync(DISCOVERY, 'utf8'));
  } else {
    console.log('Discovering videos on the channel…');
    videos = await discoverVideos({ delayMs });
    writeJsonAtomic(DISCOVERY, videos);
    console.log(`Found ${videos.length} eligible videos (≥10 min, not upcoming/live).`);
  }
  videos = videos.slice(0, opts.limit);

  // 2. Fetch (incremental, resumable)
  const errors = new Map();
  let fetched = 0;
  for (const [i, v] of videos.entries()) {
    const cached = readCached(v.id);
    const want = opts.only || !cached || isRecent(cached, opts.refreshDays);
    if (!want || opts.offline) continue;
    process.stdout.write(`[${i + 1}/${videos.length}] ${v.id} ${v.title ?? ''} … `);
    try {
      const info = await fetchVideo(v.id);
      writeJsonAtomic(cachePath(v.id), info);
      fetched++;
      console.log(`${info.comments.length} comments`);
    } catch (e) {
      errors.set(v.id, e.message);
      console.log(`ERROR ${e.message}`);
    }
    await sleep(delayMs);
  }

  // 3. Build the dataset from the cache. --only fetched a single video, but the
  //    dataset still covers every discovered video that is cached.
  if (opts.only && existsSync(DISCOVERY)) {
    const known = JSON.parse(readFileSync(DISCOVERY, 'utf8'));
    videos = known.some((k) => k.id === opts.only) ? known : [...known, ...videos];
  }
  const entries = [];
  const closeCalls = [];
  for (const v of videos) {
    const info = readCached(v.id);
    if (info && !errors.has(v.id)) {
      const { entry, closeCall } = buildVideoEntry(info, overrides);
      entries.push(entry);
      if (closeCall) closeCalls.push(entry);
    } else if (errors.has(v.id)) {
      entries.push(errorEntry(v));
    }
  }

  const dataset = buildDataset(entries, overrides);
  const problems = validate(JSON.parse(serialize(dataset)), readJson(join(ROOT, 'data', 'schema.json')));
  if (problems.length) throw new Error(`Dataset failed validation:\n  ${problems.slice(0, 10).join('\n  ')}`);
  writeJsonAtomic(OUT, serialize(dataset));

  // 4. Summary
  const v = dataset.videos;
  const count = (s) => v.filter((x) => x.status === s).length;
  console.log('\nSummary');
  console.log(`  videos in dataset   ${v.length} (fetched this run: ${fetched})`);
  console.log(`  tracks              ${v.reduce((n, x) => n + x.tracks.length, 0)}`);
  console.log(`  no track list       ${count('no-tracklist')}`);
  console.log(`  fetch errors        ${count('fetch-error')}`);
  if (closeCalls.length) {
    console.log('\nClose calls (runner-up list within one line; check, then use overrides.source if wrong):');
    for (const e of closeCalls) console.log(`  https://www.youtube.com/watch?v=${e.id}  ${e.title}`);
  }
  console.log(`\nWrote ${OUT.replace(ROOT, '')}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
