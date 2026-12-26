# 0013: Narration and captions

A voice can speak over a film, and words can stand on its picture. The `studio` skill's `narrate.py` and `captions.mjs` do
the work; the app calls them after the music, so the film's sound steps back under the voice.

- **A line belongs to a clip, not to a second of the film** (`studio/narration.json`). It moves with its clip when the cut
  changes. A line whose clip is gone is left out, and the page says so. Two lines never speak at once: the second waits.
- **Claude writes, the user decides.** The first script is there to work on, and changes nothing in the film. A later one
  waits in `studio/narration-offer.json` beside the user's own.
- **The voices are Microsoft's, online.** The text of the lines leaves the PC, so only the user's button sends it, never a
  render or Claude, and the page says it above that button. Each voice file is named by its text and its speaker, so a line
  is sent once.
- **A render refuses what would sound wrong** before it starts: a line without a voice, or one that goes on after the end.
- **What was said in the flight is checked by the user first.** The transcript is made by a program and is often wrong, so a
  spoken line stands on the picture only when chosen, in the words the user leaves there.
- **Subtitles are always made**: `final.srt` beside the film has everything spoken in it by the narration, and the chosen
  lines of the flight. Words on the picture are a choice, because they need the picture encoded once more.

Voice files are kept when space is freed ([0008](0008-what-may-be-deleted.md)): they are small, and to make them again
sends the text again. The voices need Python with `edge-tts`, in the `music-venv` of [0012](0012-music.md).
