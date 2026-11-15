# Proposal

## Why

Marc Rebillet improvises several songs in each livestream on his YouTube channel (https://www.youtube.com/marcrebillet). The songs are never released as separate tracks. The only index of them is the timestamp lists that viewers post in the comments ("12:34 Coffee in the morning song"), scattered across hundreds of videos. This project collects all of those lists into one browsable, searchable catalog where every entry links straight to its moment in the stream.

## What Changes

- Set up this folder as a **private GitHub repository** (`gh repo create --private`) with `main` as the default branch.
- Add a **local harvesting tool**, run with `npm run scrape`, that:
  - lists every video on the channel and keeps livestreams and long uploads (Shorts and short clips are excluded)
  - fetches each video's description and its top comments with `yt-dlp`
  - finds the best timestamp list in the description, chapters or comments and parses it into tracks (start time, end time, title)
  - writes a normalized, versioned dataset (`data/tracks.json`) that is committed to the repo
  - caches raw fetches and resumes incrementally, so later runs only process new or changed videos
- Add a **static catalog site** built with the user's `kakao-components` web components (github.com/georgno/kakao-components, added as a git submodule pinned to a tag). Users can:
  - search and filter all tracks
  - browse tracks grouped by stream
  - open any track on YouTube at its exact timestamp (`&t=<seconds>s`)
  - see where each track list came from (the comment author, or the description)
  - see each stream's "Most replayed" graph, with its most replayed track marked by a flame
  - see thumbnails, loaded straight from YouTube and never stored: the video thumbnail for a stream, and the seek-bar preview frame at a track's start for a track
- Add a **build step** (`npm run build`), which renders the site into `dist/` with no framework, and a **GitHub Actions workflow** that builds and deploys `dist/` to GitHub Pages on every push to `main`.
- Allow **manual overrides** (`data/overrides.json`) to fix titles, pick a different source comment for a video, or exclude a video. Overrides are applied the same way on every run.

## Capabilities

### New Capabilities
- `track-harvesting`: Discovers the channel's eligible videos, fetches their descriptions and comments, picks and parses timestamp lists, applies manual overrides, and writes the track dataset.
- `track-catalog-site`: The static web page that presents the dataset: listing, search and filtering, per-stream grouping, YouTube deep links and source attribution, laid out with kakao-components.
- `site-publishing`: The reproducible build of the static site from the dataset and kakao-components, and its deployment to GitHub Pages.

### Modified Capabilities
<!-- None: the project has no existing specs. -->

## Impact

- **New repo**: a private GitHub repo `georgno/marc-rebillet-tracks`. GitHub Pages on a private repo needs a plan that supports it (GitHub Pro, Team or Enterprise). Otherwise the repo must be made public to publish. This is recorded as a risk in design.md.
- **Dependencies**: Node.js ≥ 20 (build and scraper), `yt-dlp` on the machine that runs the scrape (it is not installed yet; it is only needed locally, not in CI), and `kakao-components` as a git submodule.
- **Data**: `data/tracks.json` and `data/overrides.json` are committed. The raw fetch cache (`.cache/`) is gitignored.
- **External systems**: YouTube, read-only through `yt-dlp`, rate-limited and run locally by the user. No API keys and no server-side runtime.
- **Content**: track titles are written by commenters and credited to them. The site links to YouTube and does not host any media.
