# 0017: A highlight is a second cut

The flight in one or two minutes, for the places where nobody watches the whole film.

- **It is an ordinary cut**, so the same rules and the edit engine check it, Claude is asked in the same way as for the first
  cut (`askCut`), and `edit.mjs` renders it. Nothing about it touches the film's cut.
- **Shots set up for the film may be shortened in it.** They are listed in its `dropShots`, so the engine lets them go.
- **It is edited on a page of its own**, not in the cutting room: titles, edges, order, and what to leave out. That is enough
  for ten clips. It plays with the cutting room's player.
- **A conversation may propose changes to it** ([0007](0007-conversations.md)), in the same form as to the film, played as
  Before and After. What waits is dropped when another highlight takes its place, as its clips have the same names.
- **There is one.** Another takes its place, with the user's changes, and the page says so before. The video stays until a new
  one is made.
- **It opens on the map and closes on an end screen**, as the film does ([0025](0025-opening-and-end-screen.md)), with fewer
  shots. Its pages say other words than the film's, so they are kept apart, in `studio/bookends/highlight`. Without them
  it has one plain shot at each end, which is one press away.
- **It has the film’s music in front**, as a Short does ([0016](0016-shorts.md)), from the phrase where the track is
  strongest, and neither effects nor narration. Its preview plays the same track from the same place beside the footage.
  A track that is too short, or composed, is only repeated there: it is made to fit with the video.
- **One player.** While the video is up to date it plays there, with a switch to the preview. After a change, or when a clip
  is pressed, the preview plays: an old video beside it would only look like a second copy.

It is in `studio/highlight.json`, the video is `shorts/highlight.mp4`. The studio skill writes a `highlight.mp4` beside the
film: that one is the user's, and is never replaced.
