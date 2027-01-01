# 0016: Vertical Shorts

A Short is a story of its own, 25 to 60 seconds, from all the footage of a flight and not only from its film.

- **The studio skill makes them** (`short.mjs`): the crop, the words, the joins. The app writes the file it reads, and
  repeats only its arithmetic for the window (`windowOf` in `core/shorts.ts`), so the page shows what the video will.
  When that script's framing changes, change it too.
- **Claude is asked twice.** First for the stories, checked in `shortProblems` before they are shown, as a cut is. Then for
  the place of the aircraft in each shot, from the script's pictures with a grid. Telemetry can't tell it: the camera is
  the user's.
- **The aircraft is never cut off by a guess.** A shot without a place, as when Claude can't say or framing failed, shows
  the whole picture as a band over a blurred one. The user can move both ends of the aircraft.
- **The words are the skill's too.** The opening has its title at the top. Every other full shot has a caption at the
  lower left, a small line (`sub`) over one to three large ones (`text`), which the skill draws with `short-caption.mjs`.
  With a skill from before that file, captions are one plain line, and a Short only counts as out of date once the skill
  can draw the new ones.
- **New ideas are added, never put in place of what is there.** Making a video is the user's button. Deleting a Short
  asks first, as its video goes too, and is a request of its own: a page with an old list can't delete by saving it.
- **A conversation may propose changes to a Short** ([0007](0007-conversations.md)): its shots, its words, its music and end
  screen. Shots have ids (`s1`, `s2`…) for that, given when an older file is read. A shot that would show other footage
  comes with the place of the aircraft, which Claude is asked for as for a new Short. Without an answer it shows the whole
  picture. New Shorts and deleting one stay with the keys on the page.
- **It closes on an end screen, and the app's logo is on its first shot** when the app was filmed. There is no map: a Short
  has three seconds to catch somebody. The skill's `bookends.mjs` draws only wide pages, so the app draws these two itself
  (`media/short-pages.ts`), with the skill's `graphic.mjs`, and lays them over the finished Short. What moves in the frame is
  the calm shot the film ends on, as one more clip of `short.mjs`. New Shorts have it; a tick takes it away. Older ones don't,
  until it is ticked.
- **The music is the film's** ([0012](0012-music.md)), in front and in one piece. Effects and narration belong to the clips
  of the cut, so a Short has none.

They are in `studio/shorts.json`, the videos in `shorts/`. The publish kit has a post for each ([0026](0026-kit-for-every-video.md)). Nothing posts them.
