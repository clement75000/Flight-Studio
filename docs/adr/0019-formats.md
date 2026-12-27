# 0019: Formats are words

A pilot makes the same kinds of film again and again: an airline route, a scenic hop. A format says what such a film is like.

- **It is a name and a text**, not a template of clips. No two flights have the same footage, so a fixed list of clips would
  not fit the next one, and Claude already follows words. The user can read and change all of it.
- **It is the user's.** Two are there to begin with, and can be changed or removed like the others, under Settings.
- **A flight keeps a copy** of the format it was made with, in `studio/flight.json`. Changing or removing a format changes no
  film that is there. Asking for a new cut takes the format as it reads then.
- **Between the house style and the brief.** The style holds for every film, the format for a kind, the brief for this one. Where
  the first two differ, the format counts. The shot plan, the first cut, notes, the critic, the music, the effects and the
  narration get it. Shorts and the highlight do not: they are films of another length and form.
- **A film can become a format.** The app writes down the shape of its cut (length, pace, share of each phase, titles) without
  asking Claude, and the user finishes the text. Nothing about the one flight goes into it.
