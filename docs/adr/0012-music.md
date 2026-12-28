# 0012: Music, and sound that is laid on the film

A film can have music. The app says what to look for, and the user brings it: a file of their own, a free recording it
found, or a piece composed on this PC. Making and mixing is the `music` skill's work; the app calls its scripts.

- **A film has as many tracks as the user brings.** One is fitted to the whole film. With several, Claude chooses which one
  carries which part of the story, and the user is not asked where: ticking them, or saying whose they are, is the ask. It
  goes by what can be measured (tempo, phrases, how the loudness goes) and by the cut, and may leave one out, with the
  reason. It runs by itself once for each new track, with the limits of [0010](0010-after-landing.md), and after another
  first cut; a key on the page does it again, with the user's words. Until then, or without Claude, the tracks take turns.
- **Several tracks are joined as the skill advises**: each is one uncut stretch that goes out under the next, and only the last
  keeps its own ending. The skill fits each to its part, and the app lays them one after the other. A track that is too
  short, with nothing to repeat, makes room for the next. The plan (`studio/music-plan.json`) names clips, so it moves with
  the cut. A Short and the highlight have the one track that is heard at their place in the film.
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
- The last track, when it is too short and has no stretch the skill can repeat, ends in silence. The pages say where.
- `studio/rendered.json` says what the film was made of, so a film older than its music is pointed out like one older than
  its cut.

Searching sends the user's words to Openverse, the Internet Archive and Wikimedia Commons, and the page says so. The
scripts need Python with numpy, in a `music-venv` of its own: the recorder's Python must keep working.
The app sets it up ([0021](0021-setting-up-python-parts.md)).
