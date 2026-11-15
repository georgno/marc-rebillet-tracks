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

test('ranges give start and end, wherever they sit in the line', () => {
  assert.deepEqual(parseLine('12:00 - 15:30 Shower Song'), { startSec: 720, endSec: 930, title: 'Shower Song' });
  assert.deepEqual(parseLine('2.Waiting On The Bus [1:55 - 12:45]'), { startSec: 115, endSec: 765, title: 'Waiting On The Bus' });
  assert.deepEqual(parseLine('everything is okay : 0:00 - 7:47'), { startSec: 0, endSec: 467, title: 'everything is okay' });
  assert.deepEqual(parseLine('1. walk it, pt. 1 [0:00 - 2:10]'), { startSec: 0, endSec: 130, title: 'walk it, pt. 1' });
  assert.deepEqual(parseLine('white claws : 47:43 - 1:02:24'), { startSec: 2863, endSec: 3744, title: 'white claws' });
  // Two timestamps that are not a range still don't count mid-line.
  assert.equal(parseLine('loved 3:00 and 5:00 lol'), null);
});

test('numbering without a space, and "(part N)" lines under a song heading', () => {
  assert.equal(parseLine('1.Prelude [0:55 - 1:55]').title, 'Prelude');
  assert.equal(parseLine('1.5 Degrees 3:00').title, '1.5 Degrees');
  const t = parseText('3.Hello From The Other Side of the World\n  (part 1) [17:15  - 24:20]\n  (part 2) [24:22 - 26:48]');
  assert.deepEqual(t.map((x) => x.title), ['Hello From The Other Side of the World (part 1)', 'Hello From The Other Side of the World (part 2)']);
});

test('"(part N) …" lines continue the last full song title', () => {
  const t = parseText('9.COLAB OF A LIFETIME [54:47 - 62:20]\n(part 2) FEAT. NORY [62:20 - 63:56]\n(part 4-outro) Gotta Lubricate [68:49 - 70:03]\n10.Hot [88:57 - 100:38]');
  assert.deepEqual(t.map((x) => x.title), [
    'COLAB OF A LIFETIME',
    'COLAB OF A LIFETIME (part 2) FEAT. NORY',
    'COLAB OF A LIFETIME (part 4-outro) Gotta Lubricate',
    'Hot',
  ]);
  // A song whose own name has "pt." in it is left alone.
  assert.equal(parseText('1. walk it, pt. 1 [0:00 - 2:10]')[0].title, 'walk it, pt. 1');
  const body = parseText('5:00 Parts of the Human Body\n9:00 Part 2 of the Human Body (Touch my Body)');
  assert.equal(body[1].title, 'Part 2 of the Human Body (Touch my Body)');
});

test('minutes past the hour without hours ("100:38")', () => {
  assert.deepEqual(parseLine('Hot [88:57 - 100:38]'), { startSec: 5337, endSec: 6038, title: 'Hot' });
  assert.deepEqual(parseLine('125:10 Finale'), { startSec: 7510, title: 'Finale' });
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

test('an explicit end is used when it falls before the next start', () => {
  const t = normalizeTracks([{ startSec: 0, endSec: 100, title: 'A' }, { startSec: 200, endSec: 999, title: 'B' }, { startSec: 300, title: 'C' }], 400);
  assert.deepEqual(t.map((x) => x.endSec), [100, 300, 400]);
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
