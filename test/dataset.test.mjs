import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildVideoEntry, buildDataset, serialize, validate, readJson, errorEntry } from '../scripts/lib/dataset.mjs';

const schema = readJson(new URL('../data/schema.json', import.meta.url));

const lines = (n) => Array.from({ length: n }, (_, i) => `${i + 1}:00 Song ${i + 1}`).join('\n');

function info(extra = {}) {
  return {
    id: 'abcdefghijk',
    title: 'Live stream',
    upload_date: '20250301',
    duration: 3600,
    description: '',
    comments: [
      { id: 'Ugx123', text: lines(4), like_count: 3, author: '@small', parent: 'root' },
      { id: 'Ugx999', text: lines(10), like_count: 50, author: '@someviewer', parent: 'root' },
    ],
    ...extra,
  };
}

test('entry records comment attribution and stable track ids', () => {
  const { entry } = buildVideoEntry(info());
  assert.equal(entry.status, 'ok');
  assert.deepEqual(entry.source, { kind: 'comment', author: '@someviewer', commentId: 'Ugx999', likes: 50 });
  assert.equal(entry.publishedAt, '2025-03-01');
  assert.equal(entry.tracks[0].id, 'abcdefghijk-60');
  assert.equal(entry.tracks.at(-1).endSec, 3600);
});

test('serialization is byte-identical across runs apart from generatedAt', () => {
  const a = serialize(buildDataset([buildVideoEntry(info()).entry], undefined, '2026-01-01T00:00:00.000Z'));
  const b = serialize(buildDataset([buildVideoEntry(info()).entry], undefined, '2026-01-01T00:00:00.000Z'));
  assert.equal(a, b);
});

test('a built dataset passes the schema; a broken one fails', () => {
  const ds = buildDataset([buildVideoEntry(info()).entry, errorEntry({ id: 'zzzzzzzzzzz', title: 'x', duration: 900 })]);
  assert.deepEqual(validate(JSON.parse(serialize(ds)), schema), []);
  const broken = JSON.parse(serialize(ds));
  broken.videos[0].tracks[0].startSec = -1;
  delete broken.videos[0].status;
  const errors = validate(broken, schema);
  assert.ok(errors.some((e) => e.includes('missing status')));
  assert.ok(errors.some((e) => e.includes('startSec')));
});

test('override: forced source comment wins over a longer list', () => {
  const { entry } = buildVideoEntry(info(), { source: { abcdefghijk: 'Ugx123' } });
  assert.equal(entry.source.commentId, 'Ugx123');
  assert.equal(entry.tracks.length, 4);
});

test('override: excluded video is not in the dataset', () => {
  const ds = buildDataset([buildVideoEntry(info()).entry], { exclude: ['abcdefghijk'] });
  assert.equal(ds.videos.length, 0);
});

test('override: rename and curated track list', () => {
  const renamed = buildVideoEntry(info(), { rename: { 'abcdefghijk-60': 'Better Title' } }).entry;
  assert.equal(renamed.tracks[0].title, 'Better Title');
  const curated = buildVideoEntry(info(), { tracks: { abcdefghijk: [{ startSec: 30, title: 'Only Song' }] } }).entry;
  assert.deepEqual(curated.source, { kind: 'curated' });
  assert.deepEqual(curated.tracks, [{ id: 'abcdefghijk-30', title: 'Only Song', startSec: 30, endSec: 3600 }]);
});

test('no usable list gives status no-tracklist', () => {
  const { entry } = buildVideoEntry(info({ comments: [] }));
  assert.equal(entry.status, 'no-tracklist');
  assert.deepEqual(entry.tracks, []);
});

test('storyboard: the sharpest sheet with a $M template is kept', async () => {
  const { pickStoryboard } = await import('../scripts/lib/youtube.mjs');
  const formats = [
    { format_note: 'storyboard', url: 'https://i.ytimg.com/sb/x/L0/default.jpg', width: 48, height: 27, columns: 10, rows: 10, fps: 0.01 },
    { format_note: 'storyboard', url: 'https://i.ytimg.com/sb/x/L1/M$M.jpg?sigh=a', width: 80, height: 45, columns: 10, rows: 10, fps: 0.1 },
    { format_note: 'storyboard', url: 'https://i.ytimg.com/sb/x/L2/M$M.jpg?sigh=b', width: 160, height: 90, columns: 5, rows: 5, fps: 0.1 },
    { format_note: 'DASH video', url: 'https://example.com/v', width: 1920 },
  ];
  assert.deepEqual(pickStoryboard(formats), { url: 'https://i.ytimg.com/sb/x/L2/M$M.jpg?sigh=b', w: 160, h: 90, cols: 5, rows: 5, fps: 0.1 });
  assert.equal(pickStoryboard([]), null);
  const { entry } = buildVideoEntry(info({ storyboard: pickStoryboard(formats) }));
  assert.deepEqual(validate(JSON.parse(serialize(buildDataset([entry]))), schema), []);
});

test('heatmap: sorted, clamped, rounded values; null without data', async () => {
  const { pickHeatmap } = await import('../scripts/lib/youtube.mjs');
  const hm = [
    { start_time: 76, end_time: 152, value: 0.28412 },
    { start_time: 0, end_time: 76, value: 1 },
    { start_time: 152, end_time: 228, value: 1.2 },
  ];
  assert.deepEqual(pickHeatmap(hm), [1, 0.284, 1]);
  assert.equal(pickHeatmap(undefined), null);
  assert.equal(pickHeatmap([]), null);
  const { entry } = buildVideoEntry(info({ heatmap: [0.1, 0.5, 0.2] }));
  assert.deepEqual(entry.heatmap, [0.1, 0.5, 0.2]);
  assert.deepEqual(validate(JSON.parse(serialize(buildDataset([entry]))), schema), []);
});

test('override: source can force chapters, the description, or no list', () => {
  const chapters = [1, 2, 3].map((m) => ({ start_time: m * 60, title: `Ch ${m}` }));
  assert.equal(buildVideoEntry(info({ chapters }), { source: { abcdefghijk: 'chapters' } }).entry.source.kind, 'chapters');
  assert.equal(buildVideoEntry(info({ description: lines(3) }), { source: { abcdefghijk: 'description' } }).entry.source.kind, 'description');
  assert.equal(buildVideoEntry(info(), { source: { abcdefghijk: 'none' } }).entry.status, 'no-tracklist');
});
