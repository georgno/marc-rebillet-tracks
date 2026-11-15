# Spec Delta

## Purpose

Turns the committed dataset and the pinned kakao-components into a self-contained static site with one command, and publishes it to GitHub Pages automatically.

## ADDED Requirements

### Requirement: One-command build
Running `npm run build` from a fresh clone (submodules initialized, dependencies installed) SHALL produce a complete static site in `dist/` from `data/tracks.json` and the site sources. It SHALL NOT need network access, YouTube access or `yt-dlp`.

#### Scenario: Offline build
- **WHEN** `npm ci && npm run build` runs on a clean clone with no network access after install
- **THEN** `dist/index.html` and every asset it references exist in `dist/`

### Requirement: Self-contained output
The built site SHALL reference only files inside `dist/`, using relative URLs, so it works when served from a sub-path such as `https://<user>.github.io/marc-rebillet-tracks/`. Only the kakao-components files the page uses SHALL be copied into `dist/`.

#### Scenario: Served from a sub-path
- **WHEN** `dist/` is served under `/marc-rebillet-tracks/`
- **THEN** the page loads with no 404 for any script, stylesheet, font or data file

#### Scenario: No unused component files
- **WHEN** the build finishes
- **THEN** `dist/` contains no kakao-components demo, construction or archive pages

### Requirement: Build validation
The build SHALL fail with a non-zero exit code and a clear message if `data/tracks.json` is missing, has an unsupported schema version or fails schema validation, or if a kakao-components file the page needs is missing.

#### Scenario: Missing submodule
- **WHEN** the kakao-components submodule is not initialized
- **THEN** the build exits non-zero and tells the user to run `git submodule update --init`

### Requirement: Local preview
Running `npm run dev` SHALL build the site and serve `dist/` on a local port, rebuilding when site sources or the dataset change.

#### Scenario: Preview after edit
- **WHEN** the user edits a site source file while `npm run dev` is running
- **THEN** the served site reflects the change after a reload

### Requirement: Automated deployment
A GitHub Actions workflow SHALL, on every push to `main`, every pull request and on manual dispatch, check out the repo with submodules and run the tests and the build. Once deployment is enabled for the repository, pushes to `main` SHALL also deploy `dist/` to GitHub Pages. It SHALL NOT run the harvester.

#### Scenario: Push deploys
- **WHEN** deployment is enabled and a commit that updates `data/tracks.json` is pushed to `main`
- **THEN** the workflow builds the site and the published page shows the new data

#### Scenario: Deployment not enabled
- **WHEN** a commit is pushed to `main` while deployment is not enabled
- **THEN** the tests and the build run, and nothing is deployed

#### Scenario: Build failure blocks deploy
- **WHEN** the build step fails
- **THEN** nothing is deployed and the previously published site stays live
