# Spec Delta

## Purpose

Builds and maintains a complete dataset of Marc Rebillet's improvised tracks by finding the community-written timestamp lists for every eligible video on his YouTube channel and turning them into structured track records.

## ADDED Requirements

### Requirement: Eligible video discovery
The harvester SHALL enumerate all public videos and past livestreams of the channel `@marcrebillet` and treat as eligible every video with a duration of at least 10 minutes. Shorts and videos shorter than 10 minutes SHALL be excluded.

#### Scenario: Livestream is eligible
- **WHEN** the channel has a past livestream of 2 h 14 min
- **THEN** the video is included in the set of videos processed

#### Scenario: Short is excluded
- **WHEN** the channel has a 45-second Short
- **THEN** the video is not processed and does not appear in the dataset

### Requirement: Timestamp list source selection
For each eligible video the harvester SHALL consider the video description, YouTube chapters and top-level comments as candidate sources. It SHALL select as primary source the description or comment with the most valid timestamp lines, provided it has at least 3. Ties SHALL go to the description, then the uploader's comment, then the most liked comment. Chapters SHALL be used only when no description or comment qualifies.

#### Scenario: Comment list beats sparse description
- **WHEN** the description holds 1 timestamp and a comment holds 14 timestamp lines
- **THEN** the comment is selected as the primary source

#### Scenario: Automatic chapters do not beat a song list
- **WHEN** a video's chapters have 19 lines and a viewer comment naming the songs has 18
- **THEN** the comment is selected as the primary source

#### Scenario: No usable list
- **WHEN** no candidate has 3 or more valid timestamp lines
- **THEN** the video is recorded with zero tracks and status `no-tracklist`

### Requirement: Timestamp line parsing
The harvester SHALL parse timestamps written as `M:SS`, `MM:SS`, `MMM:SS` or `H:MM:SS` anywhere on a line, and a start–end range (`[1:55 - 12:45]`) anywhere on a line as one track. The rest of the line, with list markers, separators (`-`, `–`, `|`, `:`) and surrounding whitespace stripped, SHALL become the track title. Lines without a timestamp SHALL be ignored, and a time of day (followed by am/pm or a time zone) SHALL NOT count as a timestamp.

#### Scenario: Common formats
- **WHEN** a comment contains the lines `0:00 intro`, `12:34 - Coffee Song` and `1:02:03 | Gym Bro Anthem`
- **THEN** tracks start at 0, 754 and 3723 seconds, with titles `intro`, `Coffee Song` and `Gym Bro Anthem`

#### Scenario: Range after the title
- **WHEN** a comment line reads `2.Waiting On The Bus [1:55 - 12:45]`
- **THEN** a track titled `Waiting On The Bus` starting at 115 seconds and ending at 765 seconds is produced

#### Scenario: Part lines continue a song
- **WHEN** a line `(part 2) FEAT. NORY [62:20 - 63:56]` follows the track `COLAB OF A LIFETIME`
- **THEN** the track is titled `COLAB OF A LIFETIME (part 2) FEAT. NORY`

#### Scenario: Clock times in a story comment
- **WHEN** a comment tells a story with lines like `5:09 pm EST: on the phone with my sister` and `1:29p we leave`
- **THEN** none of those lines produce a track

#### Scenario: Timestamp after the title
- **WHEN** a line reads `Mushroom Song 45:10`
- **THEN** a track titled `Mushroom Song` starting at 2710 seconds is produced

### Requirement: Track ordering and end times
Tracks of one video SHALL be sorted by start time, and exact duplicate start times SHALL be merged. Each track's end time SHALL be the end its list gives explicitly when that falls before the next track's start; otherwise the next track's start time, and for the last track the video duration. A timestamp beyond the video duration SHALL be discarded.

#### Scenario: Derived end time
- **WHEN** tracks start at 600 s and 900 s in a 3600 s video
- **THEN** the first track ends at 900 s and the second ends at 3600 s

#### Scenario: Out-of-range timestamp
- **WHEN** a parsed timestamp is 2:30:00 in a 2-hour video
- **THEN** that line produces no track

### Requirement: Dataset output
The harvester SHALL write `data/tracks.json` containing a schema version, the generation time and one entry per eligible video. Each entry SHALL hold the video id, title, publish date, duration, status, source attribution (kind, comment author and comment id if any) and its ordered tracks. Each track SHALL have a stable id, title, start and end seconds.

#### Scenario: Stable track ids
- **WHEN** the harvester runs twice on unchanged input
- **THEN** `data/tracks.json` is identical in both runs apart from the generation time

#### Scenario: Attribution recorded
- **WHEN** a video's tracks come from a comment by `@someviewer`
- **THEN** the video entry names `comment` as its source kind and records `@someviewer` and the comment id

### Requirement: Storyboard capture
For each fetched video the harvester SHALL record its sharpest storyboard (the seek-bar preview sprite sheets YouTube serves): the sheet URL template, frame size, columns and rows per sheet, and frames per second. A video without one SHALL record no storyboard.

#### Scenario: Storyboard recorded
- **WHEN** a fetched video offers storyboards of 48, 80 and 160 px frame width
- **THEN** its entry records the 160 px storyboard with its URL template, grid size and frame rate

#### Scenario: No storyboard
- **WHEN** a fetched video offers no storyboard
- **THEN** its entry has a null storyboard and the dataset is still valid

### Requirement: Replay heatmap capture
For each fetched video the harvester SHALL record YouTube's "Most replayed" graph as an ordered list of evenly spaced values between 0 and 1. A video that has no such graph SHALL record none.

#### Scenario: Heatmap recorded
- **WHEN** a fetched video has a 100-segment replay graph
- **THEN** its entry holds 100 values in time order, each between 0 and 1

#### Scenario: No heatmap yet
- **WHEN** a fetched video is too new to have a replay graph
- **THEN** its entry has a null heatmap and the dataset is still valid

### Requirement: Manual overrides
The harvester SHALL apply `data/overrides.json` on every run. An override can exclude a video, force the source (a specific comment id, the description, the chapters, or none), rename a track by video id and start time, or supply a complete track list for a video. Overrides SHALL take precedence over automatic selection.

#### Scenario: Forced source comment
- **WHEN** overrides set comment `Ugx123` as the source for video `abc`
- **THEN** tracks for `abc` are parsed from comment `Ugx123` even if another candidate has more lines

#### Scenario: Excluded video
- **WHEN** overrides exclude video `xyz`
- **THEN** `xyz` does not appear in `data/tracks.json`

### Requirement: Incremental and resumable runs
The harvester SHALL cache fetched video metadata and comments locally and, by default, fetch only videos missing from the cache. A refresh option SHALL refetch comments for videos published within a given number of days. An interrupted run SHALL resume without refetching completed videos.

#### Scenario: Second run is incremental
- **WHEN** the harvester runs after one new stream was published
- **THEN** only the new stream's metadata and comments are fetched from YouTube

#### Scenario: Interrupted run
- **WHEN** a run is aborted after 40 of 300 videos
- **THEN** the next run fetches only the remaining 260

### Requirement: Polite fetching and failure isolation
The harvester SHALL wait between YouTube requests (default at least 2 seconds) and SHALL record a failed fetch for one video as status `fetch-error` without aborting the run. At the end it SHALL print a summary of videos processed, tracks found, videos without a track list and errors.

#### Scenario: One video fails
- **WHEN** fetching comments for one video returns an error
- **THEN** the run continues, that video has status `fetch-error`, and the summary reports one error
