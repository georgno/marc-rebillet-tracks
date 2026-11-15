# Tasks

## 1. Repository and scaffold

- [x] 1.1 Add `.gitignore` (`node_modules/`, `dist/`, `.cache/`) and `package.json` (`type: module`, Node ≥ 20, scripts `scrape`, `build`, `dev`, `test`); verify `npm test` runs (no tests yet, exits 0)
- [x] 1.2 `git init -b main`, commit the scaffold and the existing `openspec/` and `.claude/` folders, then `gh repo create georgno/marc-rebillet-tracks --private --source . --remote origin --push`; verify that `gh repo view georgno/marc-rebillet-tracks --json visibility` reports `PRIVATE`
- [x] 1.3 Add the kakao-components submodule over HTTPS at `vendor/kakao-components`, pinned to tag `v0.5.0`; verify that `git submodule status` shows the `v0.5.0` commit
- [x] 1.4 Create `scripts/`, `scripts/lib/`, `site/`, `data/` (with `overrides.json` set to the empty structure from design D4) and `test/`; verify the tree matches design D1

## 2. Parsing and dataset core (pure, offline)

- [x] 2.1 Implement timestamp line parsing in `scripts/lib/parse.mjs` (formats, title cleanup, timestamp-after-title); verify with `test/parse.test.mjs` covering every parsing scenario in the track-harvesting spec
- [x] 2.2 Implement candidate scoring and source selection (≥3 lines, tie-break description → uploader → likes; chapters only as fallback, `no-tracklist`); verify with unit tests for both selection scenarios and every tie-break
- [x] 2.3 Implement sorting, dedup, end-time derivation and out-of-range removal; verify with unit tests for the derived end time and out-of-range scenarios
- [x] 2.4 Write `data/schema.json` and `scripts/lib/dataset.mjs` (assemble video entries, stable `<videoId>-<startSec>` ids, deterministic serialization, built-in validator); verify that a unit test serializing twice gives byte-identical output apart from `generatedAt`, and that an invalid document fails validation
- [x] 2.5 Implement override application (`exclude`, `source`, `rename`, `tracks`); verify with unit tests for the forced-source and excluded-video scenarios

## 3. YouTube harvesting

- [x] 3.1 Install `yt-dlp` locally and document the install in README (pipx or distro package, keep it updated); verify that `yt-dlp --version` works
- [x] 3.2 Implement `scripts/lib/youtube.mjs`: channel discovery over `/streams` and `/videos` (merged, ≥10 min filter) and per-video fetch with the top 200 comments into `.cache/videos/<id>.json`, with a configurable delay; verify with `npm run scrape -- --limit 3` that 3 cache files with comments are written and that no Short is among the discovered ids
- [x] 3.3 Implement `scripts/scrape.mjs` orchestration: incremental skip of cached videos, `--refresh-days`, `--offline`, `--only`, `--limit`, per-video `fetch-error` isolation, final summary including a "close call" review list; verify that a second `--limit 3` run fetches nothing and that `--offline` rebuilds `data/tracks.json` from the cache alone
- [x] 3.6 Record each video's sharpest storyboard (URL template, frame size, grid, fps) in the cache and dataset, schema included; verify with a unit test for storyboard selection and a refetched sample video whose computed sheet URL loads
- [x] 3.7 Record each video's replay heatmap values (or null) in the cache and dataset, schema included; verify with a unit test and a refetched sample video holding 100 values
- [x] 3.4 Document the scrape workflow in README (first full run, regular refresh, overrides, `--cookies-from-browser` fallback); verify that the commands documented in README run as written
- [x] 3.5 Run the full first crawl, review the close-call list and add overrides where the wrong comment was picked, then commit `data/tracks.json` and `data/overrides.json`; verify that the summary shows the processed, track, no-tracklist and error counts, and spot-check 5 random tracks' deep links on YouTube

## 4. Catalog site

- [x] 4.1 Create `site/index.html` that loads the kakao shared CSS/JS and the components it needs (header-bar, theme-switch, text-input, tabs, card, badge, button) from `../vendor/kakao-components/`, with page-cloak loaded per kakao rules; verify that the page opens from a static server at the repo root without console errors
- [x] 4.2 Implement `site/app.js` data loading and the All tracks view (row content, newest-first order, chunked rendering); verify in the browser that the first rows show the title, stream, date and duration (no start time) as in the spec
- [x] 4.3 Implement accent- and case-insensitive debounced search with a result count and an empty state; verify that typing "coffee" and a nonsense string give the results described in the spec
- [x] 4.4 Implement the By-stream view with tabs: stream cards with track count badges, a full video link, a `no-tracklist` note and source attribution (comment author link, description, chapters, curated); verify that switching tabs keeps the active search and that a stream credits its commenter
- [x] 4.5 Add the YouTube deep links (`&t=<s>s`, new tab) and URL state sync (`?q=&view=`); verify that opening `?q=daddy&view=streams` restores that state and that a track link opens at the correct second
- [x] 4.6 Add header facts (track and stream counts, generated date) and `site/app.css` using only `--kakao-*` tokens; verify the light and dark themes through theme-switch (the choice persists on reload), no horizontal scroll at 360 px, and full keyboard navigation
- [x] 4.7 Show video thumbnails on stream cards and storyboard frames on track rows, falling back to the video thumbnail on error, with no images stored; verify in the browser that frames match the track starts, that blocking the sheet host shows the fallback, and that `dist/` has no image files
- [x] 4.8 Add the heat bar to stream cards and the flame on each stream's most replayed track (both views, segment 0 ignored); verify in the browser that the flame sits on the peak track and that a stream without replay data shows no bar

## 5. Build and deploy

- [x] 5.1 Implement `scripts/build.mjs`: validate the dataset, copy the site, the listed kakao files (to `dist/kakao/`) and the data, rewrite vendor paths and minify (the same tool versions as kakao, skipping files with settings blocks); verify that `npm run build` produces `dist/`, and that `dist/` contains no kakao demo, construction or archive pages
- [x] 5.2 Add build failure checks (missing or invalid dataset, missing kakao file with a `git submodule update --init` hint); verify each by temporarily breaking it and checking for a non-zero exit with the expected message
- [x] 5.3 Implement `scripts/dev.mjs` (build, serve `dist/` on a local port, rebuild on changes to `site/` or `data/`); verify that editing `site/app.css` shows up after a reload
- [x] 5.4 Verify sub-path serving: serve the parent of a copy at `/marc-rebillet-tracks/` and check that the network tab has no 404s
- [x] 5.5 Add `.github/workflows/pages.yml` (checkout with submodules, Node 22, `npm ci`, `npm test`, `npm run build`, upload, deploy) and document the build and deploy in README; verify that the workflow passes `actionlint` (or a dry read) and that the README steps work on a fresh clone
- [ ] 5.6 (Deferred by the user: Pages is turned on later.) Check the account plan, then enable Pages with `gh api -X POST repos/georgno/marc-rebillet-tracks/pages -f build_type=workflow`. If the private repo is refused on the Free plan, stop and ask the user whether to make the repo public. Verify that `gh api repos/georgno/marc-rebillet-tracks/pages` returns `build_type: workflow`

## 6. End-to-end check

- [ ] 6.1 (Deferred with 5.6.) Push to `main` and verify that the Actions run succeeds, then check that the live Pages URL shows the dataset counts, that search works, and that a deep link opens YouTube at the correct time

## Workflow follow-up

- Archive the change with `/opsx:archive` once all tasks are done and the live site is verified.
