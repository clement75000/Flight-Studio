# 0015: Sound effects

A film can have sounds the simulator does not make: the sea under an outside view, a hit under the title. As with music
([0012](0012-music.md)), the app says what to look for and the user brings it.

- **The files are the user's, or there are none.** Claude names what is missing, why, and words to search with. The app
  neither searches nor makes effects: the media skills don't, and the good free ones are behind the user's own sign-in.
- **An idea is not in the film.** New ideas replace old ones without a file, and never touch what has one.
- **The user says whose a file is, as for their own music, and nothing else.** They are not asked where it plays, how
  often, or which part of it. Saying whose it is asks for it to be placed, so Claude does that without another click: once
  for each file, and not when Claude is signed out or the month's amount is passed ([0010](0010-after-landing.md)). Then
  it is a key on the page, where the user can also say what should be different.
- **Claude can't hear a file, so it is measured first**: its length, and the stretches in which something is heard. What it
  answers is made playable: never from a silence, past the end, or in a clip that is not there. An accent ends with
  the take it began in. A file that fits nowhere is left out, with the reason, and the user can leave one out too.
- **An effect has one or more places**, each with a clip and its own piece of the file. It belongs to its clips, as a line
  of the narration does ([0014](0014-narration-and-captions.md)), so it moves with the cut. In the background it lasts as
  long as its clip, and goes on without a join over clips that follow each other. It can also lie under the whole film.
- **The music skill cuts, repeats and mixes them**, in the same pass as the music, and sets their level. A film without
  music gets them the same way. The user can make one softer or louder.
- **A conversation can propose changes to these sounds**, beside changes to the cut: another place, length or loudness, or
  leaving one out. Claude is told when each plays and what the page can do, so that it never sends the user to a setting
  that is not there. The app makes each change playable before it is proposed, and the server makes it when it is
  accepted: Undo in the cutting room is about the cut only. A sound that was placed again since is not changed.
- Credits are gathered from the music and from every effect that plays, for the description.

The files are in the flight's `music/effects/`, through the page or by hand; the choices are in `studio/effects.json`,
and the files Claude was asked about by itself in `studio/effects-asked.json`.
