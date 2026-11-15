# Design

## Context

The repository is empty: it holds only `openspec/` and `.claude/`, has no git history and no GitHub remote yet. See proposal.md (Why) for motivation and the three specs for the behavior.

Constraints observed:
- **kakao-components** (`georgno/kakao-components`, public, latest tag `v0.5.0`) is a set of vanilla web components with no build step. They load as plain `<script>` tags (`components/<name>/<name>.js`, sometimes with a `<name>.css`), together with `shared/tokens.css`, `shared/themes.css`, `shared/font.css`, `shared/component-api.js` and `shared/page-cloak.js`. Most components use shadow DOM. `button`, `tabs`, `number-input` and `aside-menu` use light DOM and need their CSS file. Theming works through inherited `--kakao-*` custom properties. `<kakao-theme-switch>` already stores the user's choice in localStorage.
- kakao-components ships its own Pages workflow that minifies with `html-minifier-terser`, `terser` and `clean-css`. We can follow the same approach.
- `<kakao-list>` is a fixed-height list with a tilt effect, built for short lists. It is not suited to rendering 1000+ track rows.
- Local tooling: Node v26 is available. `yt-dlp` is **not** installed and must be installed before the first scrape (`pipx install yt-dlp` or the distro package).
- The user is logged into `gh` as `georgno`, using SSH.

## Goals / Non-Goals

**Goals:**
- One Node toolchain for both the harvester and the build, with no framework and very few dependencies.
- A deterministic dataset: re-running on the same cache produces the same JSON, so git diffs stay readable.
- A page that stays fast with a few thousand tracks on a phone.

**Non-Goals:**
- Running the scraper in CI, or on a schedule.
- Using an LLM or fuzzy matching to merge track names across different commenters. Each video uses one source list.
- Hosting audio, embedding the YouTube player, accounts, or any backend.
- Changing kakao-components itself. If a component is missing something, we note it and fix it upstream later.

## Decisions

### D1. Layout of the repo
```
scripts/
  scrape.mjs          # harvester entry (npm run scrape)
  lib/youtube.mjs     # yt-dlp wrapper (spawn, JSON parse, delay)
  lib/parse.mjs       # timestamp parsing + source selection (pure)
  lib/dataset.mjs     # build/validate tracks.json, apply overrides
  build.mjs           # site build (npm run build)
  dev.mjs             # build + watch + static server (npm run dev)
site/
  index.html  app.js  app.css
data/
  tracks.json  overrides.json  schema.json
vendor/kakao-components/   # git submodule @ v0.5.0
test/                 # node:test unit tests for parse + dataset
.cache/               # gitignored raw yt-dlp output, one JSON per video
.github/workflows/pages.yml
```
Alternative considered: separate packages for the scraper and the site. That is unnecessary at this size.

### D2. Fetching through yt-dlp, as a child process
- Discovery: run `yt-dlp --flat-playlist -J` on both `https://www.youtube.com/@marcrebillet/streams` and `/videos`, then merge by id. Flat entries include `duration`, which lets us apply the 10-minute filter before any per-video fetch.
- Per video: run `yt-dlp --skip-download --write-comments --extractor-args "youtube:comment_sort=top;max_comments=200,all,0" -J <url>`. This returns the description, chapters, duration, upload date and the top 200 top-level comments, without replies. Timestamp lists are nearly always top-level comments among the top-liked ones, so 200 is plenty and keeps each fetch around 10 seconds.
- Each result is written to `.cache/videos/<id>.json` before parsing, so parsing can be rerun offline (`npm run scrape -- --offline`).
- Flags: `--refresh-days N` refetches videos published in the last N days, because comments keep arriving after a stream. `--limit N` and `--only <id>` help with debugging. `--delay` defaults to 2 seconds.
- Alternative: YouTube Data API. The user chose not to use it, so no key or quota is involved.

### D3. Parsing and source selection (pure functions, unit-tested)
- Timestamp regex: `(?<![\d:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])`. Minutes may have three digits when no hour is given (`100:38`). A line counts as valid when it has exactly one timestamp, when the first timestamp leads the line, or when its two timestamps form a range (joined by `-`, `–`, `to`) anywhere in the line. A range's end becomes the track's end when it falls before the next start, so durations skip the talk between songs. A title that starts with `(part N)` is prefixed with the song before it (a heading line without a timestamp, or the last full title). The title is the line with the timestamp, list bullets (`•-–—*|>`), leading numbering (`1.`, `#1`) and wrapping brackets/quotes removed, then trimmed. Lines left with an empty title get the title `Untitled`. A time directly followed by am/pm (`5:09 pm`, `11:39am`, a glued-on `1:29p`) or a time zone (`EST`, `UTC`) is a time of day, not a stream position, and is skipped. Viewers sometimes tell the story of their day that way.
- Candidates are the description, chapters (`info.chapters`) and each top-level comment. Each is scored by how many valid lines it has after the range check. A candidate needs at least 3 lines. The highest score wins. Ties go to the description, then the channel owner's comment (`author_is_uploader`), then comment likes. Chapters only compete when no description or comment qualifies. The first full crawl showed YouTube's automatic chapters ("Opening remarks", "Defining fatherhood") winning by a line or two over viewer comments that name the songs, and creator-written chapters repeat the description anyway.
- Duplicate start times are merged by keeping the first title. Times beyond the duration are dropped (see spec).
- Track id is `<videoId>-<startSeconds>`. It stays stable across runs and is unique within a video after deduplication.

### D4. Dataset format
`data/tracks.json` has the shape `{ schemaVersion: 1, generatedAt, channel, videos: [{ id, title, publishedAt, durationSec, status, source: { kind, author?, commentId?, likes? }, tracks: [{ id, title, startSec, endSec }] }] }`. Videos are sorted newest first, and tracks by start time. The file is pretty-printed with a fixed key order. `generatedAt` is the only value that changes on an idempotent run. `data/schema.json` (JSON Schema) is checked by a small dependency-free validator in `lib/dataset.mjs`, so `ajv` is not needed. Commenter handles are public on YouTube. Only the handle and comment id are stored.

`data/overrides.json` has the shape `{ exclude: [videoId], source: { videoId: commentId | "description" | "chapters" | "none" }, rename: { "videoId-startSec": "New title" }, tracks: { videoId: [{ startSec, title }] } }`.

### D5. Site: plain HTML plus one ES module, data loaded at runtime
- `site/index.html` loads the kakao shared CSS/JS and the components it uses: `header-bar`, `theme-switch`, `text-input` (search), `tabs` (All tracks / By stream), `card` (stream groups), `badge` (track counts), `button`. Track rows are plain semantic `<ul>`/`<li>` markup styled with `--kakao-*` tokens in `app.css`. We do not use `kakao-list` (see Context).
- `app.js` fetches `data/tracks.json` (copied into `dist/`), builds a flat index with a normalized search key (NFD with accents stripped, lowercased), and renders. With about 2–5k rows, filtering on each keystroke (debounced 100 ms) and rebuilding a `DocumentFragment` is fast enough. Rendering is in chunks (first 200 rows, then more via `IntersectionObserver`) to keep the first paint quick. We do not use a virtual-scroll library.
- State goes into `?q=&view=` through `history.replaceState`, as the shareable-state spec requires.
- Alternative: pre-rendering every row into static HTML. That makes the page heavy and search still needs JS, so runtime rendering is simpler.

### D6. Consuming kakao-components through a submodule
`git submodule add https://github.com/georgno/kakao-components vendor/kakao-components`, checked out at tag `v0.5.0`. We use HTTPS so CI can clone it without SSH keys. `scripts/build.mjs` keeps an explicit list of the kakao files the page needs and copies them to `dist/kakao/` with the same relative layout, so the components' internal relative imports keep working. The build fails if any file on the list is missing (spec: build validation). To upgrade, run `git -C vendor/kakao-components checkout vX.Y.Z` and commit.

### D7a. Thumbnails, loaded straight from YouTube
- Stream: `https://i.ytimg.com/vi/<id>/mqdefault.jpg` (320×180). The page derives it from the id, so the dataset needs nothing extra.
- Track: YouTube has no URL for an arbitrary frame, but it does serve the seek-bar storyboards. yt-dlp lists them as `storyboard` formats with a `$M` sheet-number URL template, frame size, `columns`, `rows` and `fps`. The harvester stores the sharpest one per video. The page computes `idx = floor((start + 5) × fps)`, clamped to the last frame (the +5 s takes the frame just after the start), then `sheet = idx / (cols×rows)` and `cell = idx % (cols×rows)`. It shows that cell by placing the sheet `<img>` (sized cols×rows times the box) inside an `overflow: hidden` box, shifted with a CSS transform. `loading="lazy"`. Rows from the same stream share sheets, so the browser cache serves most of them.
- Alternatives: downloading frames and storing them (rejected, since the user doesn't want to host files), and the `1.jpg/2.jpg/3.jpg` auto-thumbnails (only 3 fixed moments per video).

### D7b. Most replayed heat bar and flame
- yt-dlp exposes the graph as `heatmap: [{start_time, end_time, value}]`, usually 100 equal segments with values normalized per video. The harvester stores only the values (rounded to 3 decimals). Segment i covers `[i, i+1] × duration / n`.
- Hottest track: for each track, the maximum value of the segments whose midpoint falls inside the track. A track shorter than one segment uses the segment it starts in. Segment 0 is skipped, because playback always starts there. This is computed in the page, so overrides and renames need no extra data.
- The heat bar is an inline SVG area chart (`preserveAspectRatio="none"`, non-scaling strokes) with boundary lines and the hottest track's span tinted. Colours come from tokens, so it follows the theme.
- The flame is Font Awesome `fa-solid fa-fire` from kakao's bundled copy (`shared/vendor/fontawesome`), with visually hidden "Most replayed" text.
- Values are relative within one video, so the site does not rank across streams.

### D7. Build and deploy
- `build.mjs`: clean `dist/` → validate `data/tracks.json` → copy `site/*`, the kakao files and the dataset → rewrite the `<script>`/`<link>` paths in `index.html` from `../vendor/kakao-components/` to `kakao/` (in the source, those paths point at the submodule so the page also opens without building) → minify with `html-minifier-terser`, `terser` and `clean-css`, at the same versions kakao uses, as devDependencies. The minify step skips files that contain `@kakao-settings` blocks, following kakao's own rule.
- `dev.mjs`: runs the build, serves with `node:http`, and uses `fs.watch` on `site/` and `data/` to rebuild. It needs no extra dependencies.
- `.github/workflows/pages.yml` has two jobs. **build** runs on every push, pull request and manual dispatch: `actions/checkout@v4` with `submodules: true` → `setup-node@v4` (Node 22) → `npm ci` → `npm test` → `npm run build` → `upload-pages-artifact@v3` (`dist`). **deploy** runs `deploy-pages@v4` only on `main` and only when the repository variable `DEPLOY_PAGES` is `true`. Pages stays off until the user wants it (it may need a paid plan for a private repo), and in the meantime pushes still get a CI check. The deploy job alone has the `pages: write` and `id-token: write` permissions.

### D8. Repo creation
Before the first commit we add `.gitignore` (`node_modules/`, `dist/`, `.cache/`), then run `git init -b main` → `gh repo create georgno/marc-rebillet-tracks --private --source . --remote origin`. We push only after the scaffold is committed. Pages is then turned on with `gh api -X POST repos/georgno/marc-rebillet-tracks/pages -f build_type=workflow`.

## Risks / Trade-offs

- **GitHub Pages on a private repo needs a paid plan** (Pro, Team or Enterprise). → Task 1 checks the account plan. On the Free plan, the Pages-enable step fails, and we ask the user whether to make the repo public. The scraper data contains nothing private.
- **YouTube throttling or yt-dlp breakage** (frequent extractor changes, "Sign in to confirm you're not a bot"). → Cache everything, use a polite delay, make runs resumable and record per-video `fetch-error`. The README tells the user to keep `yt-dlp` updated and documents `--cookies-from-browser` as a manual fallback.
- **First full crawl takes long**, since the channel has several hundred eligible videos at roughly 10–15 seconds each. → It is a one-time cost of about 1–2 hours. Progress is printed and runs can resume.
- **Wrong comment picked**, for example a comment that lists "best moments" instead of songs, or a joke comment. → Overrides file (`source`, `rename`, `tracks`, `exclude`) and the scrape summary lists videos where the top two candidates are within 1 line of each other, so the user can review them.
- **Commenter titles can be crude or contain spoilers.** → We show them as written and credit the author. Edits go through overrides.
- **kakao-components API changes** between tags. → The submodule is pinned, and upgrades are explicit commits.
- **Storyboard URLs are signed** (`sigh=`). Without the signature YouTube returns 403, and it is unknown whether signatures expire. → On image error, the track falls back to the video thumbnail. Re-scraping (`--refresh-days`, or a full refetch) renews the URLs.
- **Large `tracks.json`** (likely 300–800 KB raw). → GitHub Pages serves it gzip-compressed, and the build minifies the copy in `dist/`.

## Migration Plan

This is a greenfield project. Rollout order:
1. Create the repo, scaffold and submodule.
2. Write the harvester and its unit tests.
3. Run the first full scrape locally and commit `data/tracks.json`.
4. Build the site.
5. Add the Pages workflow and push.

Rollback means redeploying a previous commit, or reverting `data/tracks.json`.

## Open Questions

- Should the site later get a "random track" button or year filters? These are possible follow-ups and need no change to the data model.
