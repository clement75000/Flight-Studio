# 0015: Sound effects

A film can have sounds the simulator does not make: the sea under an outside view, a hit under the title. As with music
([0012](0012-music.md)), the app says what to look for and the user brings it.

- **The files are the user's, or there are none.** Claude names what is missing, why, and words to search with. The app
  neither searches nor makes effects: the media skills don't, and the good free ones are behind the user's own sign-in.
- **An idea is not in the film.** It is once it has a file, and the user has said whose that file is, as for their own music.
  New ideas replace old ones without a file, and never touch what has one.
- **An effect belongs to a clip**, as a line of the narration does ([0014](0014-narration-and-captions.md)), so it moves with
  the cut. In the background it lasts as long as its clip.
- **The music skill mixes them**, in the same pass as the music, and sets their level. A film without music gets them the
  same way. The user can make one softer or louder.
- Credits are gathered from the music and from every effect that plays, for the description.

The files are in the flight's `music/effects/`, through the page or by hand; the choices are in `studio/effects.json`.
