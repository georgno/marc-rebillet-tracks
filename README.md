# Marc Rebillet Tracks

A searchable catalog of every song Marc Rebillet improvises on his
[livestreams](https://www.youtube.com/@marcrebillet). Viewers post timestamp lists
in the comments ("12:34 Coffee Song"). This project collects those lists, credits
the people who wrote them, and builds a static page where every track links to
its exact moment on YouTube.

- **Scraper** (`npm run scrape`): reads the channel with `yt-dlp` and writes `data/tracks.json`. It runs on your machine, never in CI.
- **Site** (`npm run build`): plain HTML/JS built from that file, using [kakao-components](https://github.com/georgno/kakao-components). Thumbnails and replay graphs load straight from YouTube; no images are stored.

## Setup

Requires Node.js 20 or newer, plus `yt-dlp` and `deno` for scraping (Arch: `sudo pacman -S yt-dlp deno`).
Recent yt-dlp versions need a JavaScript runtime like deno for YouTube. Keep yt-dlp
updated (`sudo pacman -Syu`), because YouTube changes often and old versions stop working.

```sh
git clone --recurse-submodules git@github.com:georgno/marc-rebillet-tracks.git
cd marc-rebillet-tracks
npm ci
```

If you cloned without `--recurse-submodules`, run `git submodule update --init` once.

## Updating the track data

```sh
npm run scrape                       # new videos only (cached ones are skipped)
npm run scrape -- --refresh-days 30  # also refetch comments of videos from the last 30 days
git add data && git commit -m "Update tracks"
```

New streams often get their timestamp comment a few days later. Run with `--refresh-days`
now and then to pick those up.

| Option | What it does |
| --- | --- |
| `--refresh-days N` | Refetch videos published in the last N days |
| `--only <videoId>` | Refetch one video, then rebuild the dataset from the cache |
| `--offline` | Rebuild `data/tracks.json` from `.cache/` without touching YouTube (e.g. after editing overrides) |
| `--limit N` | Only the N newest eligible videos |
| `--delay S` | Seconds between YouTube requests (default 2) |

**Notes:**
- Eligible videos are livestreams and uploads that are at least 10 minutes long; Shorts are skipped.
- The first full run takes about 30–60 minutes.
- Raw downloads are kept in `.cache/` (gitignored), so an interrupted run picks up where it stopped.

### How a track list is chosen

For each video the scraper looks at the description, the YouTube chapters and the top 200
comments. It takes the one with the most timestamp lines (at least 3). Ties go to the
description, then chapters, then Marc's own comment, then the comment with the most likes.
The chosen comment's author is credited on the page. Videos without a usable list are shown
as "No track list yet".

At the end of a run, the scraper lists **close calls**: videos where the runner-up list was
within one line of the chosen one. Check those on YouTube.

### Fixing mistakes: `data/overrides.json`

```json
{
  "exclude": ["videoIdToHide"],
  "source": { "videoId": "UgxCommentIdToUseInstead" },
  "rename": { "videoId-754": "Better title for the track at 754 s" },
  "tracks": { "videoId": [{ "startSec": 0, "title": "Intro" }, { "startSec": 300, "title": "Song" }] }
}
```

- `exclude` hides a video.
- `source` forces a specific comment (the comment id is the `lc=` value in the comment's link), or `"description"`, `"chapters"` or `"none"`.
- `rename` changes one track title, keyed by `<videoId>-<startSec>`.
- `tracks` replaces a video's list entirely. The page shows it as curated.

Apply overrides with `npm run scrape -- --offline`.

### If YouTube blocks the scraper

If you see "Sign in to confirm you're not a bot", first update yt-dlp. If that doesn't help,
pass your browser's cookies through to yt-dlp:

```sh
YTDLP_ARGS="--cookies-from-browser firefox" npm run scrape
```

Videos that fail are marked `fetch-error` and retried on the next run.

## Building the site

```sh
npm run dev     # build + serve on http://localhost:4173/, rebuilds when site/ or data/ change
npm run build   # production build into dist/ (minified)
```

**What the build does:**
- It needs no network access and no `yt-dlp`.
- It checks `data/tracks.json` against `data/schema.json` and stops with a clear message if the data or a kakao-components file is missing.
- It copies only the kakao-components files the page uses into `dist/kakao/`.

**Upgrading kakao-components:**

```sh
git -C vendor/kakao-components fetch --tags
git -C vendor/kakao-components checkout v0.6.0
git add vendor/kakao-components && git commit -m "Bump kakao-components to v0.6.0"
```

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests and the build on every push and pull request.
Deployment is switched off until you turn it on:

```sh
gh api -X POST repos/georgno/marc-rebillet-tracks/pages -f build_type=workflow
gh variable set DEPLOY_PAGES --body true
```

After that, every push to `main` publishes the site at `https://georgno.github.io/marc-rebillet-tracks/`.
GitHub Pages for a **private** repository needs a paid GitHub plan; on the free plan, make the repository public first.

## Project layout

```
scripts/scrape.mjs        scraper entry
scripts/lib/youtube.mjs   yt-dlp wrapper (discovery, per-video fetch, storyboard + heatmap)
scripts/lib/parse.mjs     timestamp parsing and source selection (pure, unit-tested)
scripts/lib/dataset.mjs   dataset assembly, overrides, validation
scripts/build.mjs         site build;  scripts/dev.mjs  dev server
site/                     index.html, app.js, app.css
data/tracks.json          the dataset (committed);  schema.json, overrides.json
vendor/kakao-components   git submodule, pinned to a tag
test/                     node:test unit tests (npm test)
openspec/                 specs and change history
```

Track names are written by YouTube commenters and credited on each stream. This project is not
affiliated with Marc Rebillet; all music lives on his channel.
