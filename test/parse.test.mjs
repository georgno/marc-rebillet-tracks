import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLine,
  parseText,
  normalizeTracks,
  candidatesFromInfo,
  selectSource,
  formatTime,
} from '../scripts/lib/parse.mjs';

test('parses M:SS, MM:SS and H:MM:SS with common separators', () => {
  const tracks = parseText('0:00 intro\n12:34 - Coffee Song\n1:02:03 | Gym Bro Anthem');
  assert.deepEqual(tracks, [
    { startSec: 0, title: 'intro' },
    { startSec: 754, title: 'Coffee Song' },
    { startSec: 3723, title: 'Gym Bro Anthem' },
  ]);
});

test('parses a timestamp written after the title', () => {
  assert.deepEqual(parseLine('Mushroom Song 45:10'), { startSec: 2710, title: 'Mushroom Song' });
});

test('strips bullets, numbering, colons, dashes and wrapping quotes', () => {
  assert.equal(parseLine('• 3:15: "Breakfast Jam"').title, 'Breakfast Jam');
  assert.equal(parseLine('1. 4:20 – Couch Song').title, 'Couch Song');
  assert.equal(parseLine('#12 10:00 — Tuba Time').title, 'Tuba Time');
  assert.equal(parseLine('(5:00) Late Night Ballad').title, 'Late Night Ballad');
  assert.equal(parseLine('0:30 “Bio Diesel (Drugs In The Park)”').title, 'Bio Diesel (Drugs In The Park)');
  assert.equal(parseLine("1:00 Marc's Mom").title, "Marc's Mom");
});

test('ranges keep the first timestamp and drop the second from the title', () => {
  assert.deepEqual(parseLine('12:00 - 15:30 Shower Song'), { startSec: 720, title: 'Shower Song' });
});

test('ignores lines without timestamps or with several non-leading timestamps', () => {
  assert.equal(parseLine('what a stream!!'), null);
  assert.equal(parseLine('loved 3:00 and 5:00 lol'), null);
  assert.equal(parseLine('at 12:345 nope'), null);
  assert.equal(parseLine('time 1:75'), null);
});

test('a bare timestamp gets the title Untitled', () => {
  assert.deepEqual(parseLine('2:00'), { startSec: 120, title: 'Untitled' });
});

test('sorts, merges duplicate starts and derives end times', () => {
  const t = normalizeTracks(
    [
      { startSec: 900, title: 'B' },
      { startSec: 600, title: 'A' },
      { startSec: 600, title: 'A dup' },
    ],
    3600,
  );
  assert.deepEqual(t, [
    { startSec: 600, endSec: 900, title: 'A' },
    { startSec: 900, endSec: 3600, title: 'B' },
  ]);
});

test('drops timestamps beyond the video duration', () => {
  const t = normalizeTracks([{ startSec: 60, title: 'ok' }, { startSec: 9000, title: 'too late' }], 7200);
  assert.deepEqual(t.map((x) => x.title), ['ok']);
});

const lines = (n, offset = 0) =>
  Array.from({ length: n }, (_, i) => `${i + 1 + offset}:00 Song ${i + 1}`).join('\n');

function info({ description = '', chapters, comments = [] } = {}) {
  return { id: 'abcdefghijk', duration: 7200, description, chapters, comments };
}

test('a 14-line comment beats a 1-timestamp description', () => {
  const cands = candidatesFromInfo(
    info({ description: 'merch 0:30', comments: [{ id: 'c1', text: lines(14), like_count: 5, parent: 'root' }] }),
  );
  const { best } = selectSource(cands);
  assert.equal(best.kind, 'comment');
  assert.equal(best.commentId, 'c1');
  assert.equal(best.tracks.length, 14);
});

test('no candidate with 3+ lines gives no source', () => {
  const { best } = selectSource(candidatesFromInfo(info({ comments: [{ id: 'c', text: '1:00 a\n2:00 b', parent: 'root' }] })));
  assert.equal(best, null);
});

test('ties go to description, then uploader, then likes; chapters only as fallback', () => {
  const chapters = [1, 2, 3].map((m) => ({ start_time: m * 60, title: `Ch ${m}` }));
  const comments = [
    { id: 'liked', text: lines(3), like_count: 100, parent: 'root' },
    { id: 'less', text: lines(3), like_count: 10, parent: 'root' },
    { id: 'marc', text: lines(3), like_count: 1, parent: 'root', author_is_uploader: true },
  ];
  assert.equal(selectSource(candidatesFromInfo(info({ description: lines(3), chapters, comments }))).best.kind, 'description');
  assert.equal(selectSource(candidatesFromInfo(info({ chapters, comments }))).best.commentId, 'marc');
  assert.equal(selectSource(candidatesFromInfo(info({ chapters }))).best.kind, 'chapters');
  assert.equal(selectSource(candidatesFromInfo(info({ comments }))).best.commentId, 'marc');
  assert.equal(selectSource(candidatesFromInfo(info({ comments: comments.slice(0, 2) }))).best.commentId, 'liked');
});

test('replies are not candidates', () => {
  const cands = candidatesFromInfo(info({ comments: [{ id: 'r', text: lines(5), parent: 'c1' }] }));
  assert.equal(cands.filter((c) => c.kind === 'comment').length, 0);
});

test('formatTime', () => {
  assert.equal(formatTime(754), '12:34');
  assert.equal(formatTime(3723), '1:02:03');
  assert.equal(formatTime(5), '0:05');
});

test('automatic chapters with more lines do not beat a song comment', () => {
  const chapters = Array.from({ length: 19 }, (_, i) => ({ start_time: i * 300, title: `Topic ${i}` }));
  const comments = [{ id: 'songs', text: lines(18), like_count: 86, parent: 'root' }];
  assert.equal(selectSource(candidatesFromInfo(info({ chapters, comments }))).best.commentId, 'songs');
});

test('clock times (am/pm, time zones) are not timestamps', () => {
  assert.equal(parseLine('5:09 pm EST: home in NJ, on the phone with my sister'), null);
  assert.equal(parseLine('11:39am: Big Daddy replies'), null);
  assert.equal(parseLine('1:29p we leave'), null);
  assert.equal(parseLine('3:00 a.m. still up'), null);
  assert.equal(parseLine('8:00 EST doors open'), null);
  // …but words that merely start with a or p after a timestamp still count.
  assert.deepEqual(parseLine('12:34 a song about pizza'), { startSec: 754, title: 'a song about pizza' });
  assert.deepEqual(parseLine('4:20 Party Time'), { startSec: 260, title: 'Party Time' });
  assert.deepEqual(parseLine('4:20 pmurt'), { startSec: 260, title: 'pmurt' });
});
