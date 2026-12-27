# 0012: Music, and sound that is laid on the film

A film can have music. The app says what to look for, and the user brings it: a file of their own, a free recording it
found, or a piece composed on this PC. Making and mixing is the `music` skill's work; the app calls its scripts.

- **Nothing is laid on a film that the user did not choose.** The choice on the Sound page is what the skill calls
  approval, so a whole track is composed or fitted only after it. No music is a choice too, and the one a film starts with.
- **Everything to choose from is in the flight's `music/` folder**: `samples/`, `library/` and `own/`, the first two laid out
  as the skill does. A file dropped into `own/` by hand is as good as one sent through the page.
- **A file of the user's is used only when they have said whose it is.** A licence that asks for a credit needs its text.
  The credit goes to Claude for the description, and the kit says so when it is missing there.
- **Claude's brief names clips, not seconds** (`studio/music-brief.json`), so it still fits after the cut has changed. The
  seconds are worked out at the render, on the bars and beats of the chosen sample.
- **The picture is rendered once.** With music, the edit engine's film is kept as `studio/picture.mp4`, and another track
  or level is only another mix, and no music again is the picture as it is. The picture and the fitted track can be made again, so they are on the list of
  [0008](0008-what-may-be-deleted.md). A film without music keeps no second copy.
- **A render keeps to the music and the narration it started with.** Another choice meanwhile leaves the film behind, and it is pointed
  out as such.
- A track that is too short, with no stretch the skill can repeat, ends in silence. The pages say where.
- `studio/rendered.json` says what the film was made of, so a film older than its music is pointed out like one older than
  its cut.

Searching sends the user's words to Openverse, the Internet Archive and Wikimedia Commons, and the page says so. The
scripts need Python with numpy, in a `music-venv` of its own: the recorder's Python must keep working.
The app sets it up ([0021](0021-setting-up-python-parts.md)).
