# 0028: The route of a flight, up to the posted videos

A flight makes several videos, and each goes its own way. The app knew one stage for the whole flight, "Publish kit ready" being
the last: a Short without a video, or a film that nobody had posted, did not show.

- **The user says what is posted.** The app never uploads and never asks a site, so it can't know. An address is optional. That
  of the film also fills in the link to the full flight in the texts of the others, unless one is there already.
- **It is kept in `studio/posted.json`**, by video: `film`, `highlight`, the number of a Short, or the file of the texts when the
  kit was made elsewhere and the app doesn't know the video. Not in `studio/kit.json`, which the Publish page saves whole.
- **Another video is not posted.** The mark of a highlight holds its story, so one that Claude makes in its place starts without.
  The number of a deleted Short may be used again: its mark goes over to its texts, which stay in the kit.
- **Only an address on the web is taken**, as the page makes a link of it.

The Flights page shows it as a second view beside the pictures. A flight's log showed its own at first; it was taken off
there, as it pushed the footage's timeline and the moments off the screen.

- **One branch for each video, from the footage they share**: cut, video, kit, posted. The steps stand under each other over all
  flights, so what is missing shows by looking down the page. Each branch ends in its next step, as a link to where it is done.
- **One set of rules** (`core/progress.ts`), made from what the Publish and Shorts pages say of the same videos.
- **A mark is told by its shape**: full, half, empty, or a square with "!" for what is out of date. No new colour (ADR 0020).
- **Posted is the end.** What is changed afterwards leaves nothing to do, or a posted flight would never be finished.
- **Nobody has to make a highlight or a Short.** One that isn't there says "Not started" and is not counted, nor is an idea for a
  Short without a video. When all videos are posted, the flight is one line.
- **Each flight is asked for on its own, once it comes in sight**: its logs have to be read, and a change to one flight then
  loads only that one again. The list of flights stays as quick as it was.

Since [0029](0029-one-file-for-each-video.md) the marks are in `publish/posted.json`.
