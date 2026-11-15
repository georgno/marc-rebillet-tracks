# Spec Delta

## Purpose

Presents the harvested track dataset as a static, searchable web page, so visitors can find any improvised Marc Rebillet track and jump straight to it on YouTube.

## ADDED Requirements

### Requirement: All tracks view
The site SHALL show every track from the dataset in a list. Each row SHALL show the track title, its stream's title and date, and its duration. The start time SHALL NOT be shown; the row's link carries it (see YouTube deep links). The list SHALL be sorted newest stream first by default, with tracks in stream order.

#### Scenario: Track row content
- **WHEN** the dataset has a 4-minute track "Coffee Song" at 12:34 in stream "Live from NYC" dated 2025-03-01
- **THEN** its row shows "Coffee Song", "Live from NYC", "2025-03-01" and "4:00", and no "12:34"

### Requirement: Search
The site SHALL provide a text search that filters tracks while the user types. Matching SHALL be case- and accent-insensitive against the track title and stream title. The number of matching tracks SHALL be shown.

#### Scenario: Search narrows results
- **WHEN** the user types "coffee"
- **THEN** only tracks whose title or stream title contains "coffee" (any case) are listed, and the result count updates

#### Scenario: No match
- **WHEN** the search matches no track
- **THEN** an empty-state message is shown instead of the list

### Requirement: By-stream view
The site SHALL offer a view that groups tracks under their stream. Each stream group SHALL show the stream title, date, track count and a link to the full video. Streams with status `no-tracklist` SHALL be listed as having no track list yet.

#### Scenario: Switching views
- **WHEN** the user selects the "By stream" view
- **THEN** tracks are shown grouped per stream, and the active search filter still applies

### Requirement: YouTube deep links
Every track SHALL link to `https://www.youtube.com/watch?v=<videoId>&t=<startSeconds>s`, opening in a new tab. The site SHALL NOT embed or host any audio or video.

#### Scenario: Track link
- **WHEN** the user activates the track starting at 754 s in video `abc123`
- **THEN** `https://www.youtube.com/watch?v=abc123&t=754s` opens in a new tab

### Requirement: Thumbnails
Each stream SHALL show its YouTube video thumbnail. Each track SHALL show the storyboard frame nearest its start time, cropped from the sprite sheet. If a video has no storyboard, or its sheet fails to load, the track SHALL show the video thumbnail instead. All images SHALL load directly from YouTube and SHALL NOT be stored in the repository or the built site.

#### Scenario: Track frame
- **WHEN** a track starts at 880 s in a video whose storyboard has 5×5 frames per sheet at one frame per 10 s
- **THEN** the track shows cell 13 of sheet 3, loaded from YouTube

#### Scenario: Sheet unavailable
- **WHEN** a track's storyboard sheet returns an error
- **THEN** the track shows the video's thumbnail instead

#### Scenario: Nothing stored
- **WHEN** the site is built
- **THEN** `dist/` contains no thumbnail or storyboard image files

### Requirement: Most replayed graph
Each stream with replay data SHALL show a heat bar of its "Most replayed" graph across the full stream, with track boundaries marked. Streams without replay data SHALL show no heat bar.

#### Scenario: Heat bar shown
- **WHEN** a stream has replay data and 15 tracks
- **THEN** its card shows the replay graph with 14 boundary marks between tracks

#### Scenario: No replay data
- **WHEN** a stream has no replay data
- **THEN** its card shows no heat bar

### Requirement: Hottest track flame
For each stream with replay data and at least two tracks, the track with the highest replay value within its time range SHALL be marked with a flame icon, in both views. The opening segment of the stream SHALL be ignored when scoring. The flame SHALL have a text alternative.

#### Scenario: Flame on the peak track
- **WHEN** a stream's replay graph peaks (outside the opening segment) during "Topic: VIP"
- **THEN** "Topic: VIP" shows a flame in the stream card and in the All tracks view, announced as "Most replayed"

### Requirement: Source attribution
Each stream's track list SHALL credit its source: for a comment, the commenter's handle linked to the comment; for the description or chapters, a note saying so; for a manual override, a note saying it was curated.

#### Scenario: Comment credit
- **WHEN** a stream's tracks came from a comment by `@someviewer`
- **THEN** the stream shows "Timestamps by @someviewer" linking to that comment

### Requirement: Shareable state
The current search text and view SHALL be reflected in the URL (query string or hash), and opening such a URL SHALL restore that state.

#### Scenario: Shared search link
- **WHEN** a user opens the site URL with `?q=daddy&view=streams`
- **THEN** the By-stream view is shown filtered by "daddy"

### Requirement: Dataset facts
The site SHALL show the total number of tracks and streams, and when the dataset was last generated.

#### Scenario: Header facts
- **WHEN** the dataset has 1,240 tracks from 180 streams generated on 2026-11-15
- **THEN** the page shows those two counts and the date 2026-11-15

### Requirement: Layout, theming and accessibility
The page SHALL be built from kakao-components for its UI elements and theming, SHALL support the light and dark themes kakao-components provides, SHALL work at 360 px width without horizontal scrolling, and SHALL be fully usable by keyboard.

#### Scenario: Mobile width
- **WHEN** the page is viewed at 360 px width
- **THEN** all content fits without horizontal page scroll

#### Scenario: Theme switch
- **WHEN** the user switches to the dark theme
- **THEN** the whole page renders in the kakao dark theme and the choice persists on reload
