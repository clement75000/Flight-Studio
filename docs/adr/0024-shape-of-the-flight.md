# 0024: The shape of the flight

Every flight looked the same on the Flights page: a small picture in a box. On the timeline the altitude was a thin line under
clips of equal height. Yet the climb, the cruise and the descent are what a pilot knows a flight by.

- **The altitude is the top edge of the picture**, on Flights and in the cutting room. The server gives 120 heights with each
  flight (`outlineOf` in `core/cover.ts`), read from the logs once. A flight that stayed on the ground has no shape, and is a whole
  picture.
- **One flight comes first** and fills the page: what waits for the user, else what is at work or newest. The others are smaller.
  With more than twelve, the page starts with the search, and a search shows only what it finds.
- **Its large picture is one frame of the footage**, made when the page first asks for it, one at a time, never while recording:
  `studio/cover.jpg`. The app picks a view of the whole aircraft in the air, rather one that the film has. The user can choose
  another from the cutting room. It stays when space is freed, as the posters do: it is small, and the page shows it.
- **Only the first flight asks for one.** The others show the poster they have, so a long list starts no work.
- **The timeline is as wide as the window**, under the page and Claude's panel beside it. The whole flight is its second view,
  no longer a strip of its own, which gives both their height.
- **A wide top bar belongs to the flight that is open.** Record, Usage and Settings are one step away then, on Flights; a
  recording that runs stays in sight.
- **The colours stay as they are** (ADR 0020).
