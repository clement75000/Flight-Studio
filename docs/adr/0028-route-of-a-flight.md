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
