# 0025: The opening and the end screen

A first cut opened on one shot with a title and ended on another. The films the user makes with the `studio` skill open on
several spectacular shots and a map with the route, and close on a page with a frame for the last shots. The skill has a script
for both, `bookends.mjs`, but the app never called it. The cutting room did not show the progress strip and the dissolves
either, though every render has them, so a cut looked plainer than its film.

- **Claude chooses the shots, the app knows the rest.** The route comes from the positions recorded at take-off and landing, the
  names of the airports and runways from the charts, the words from the cut's own titles. A flight without a known route, or one
  that ends where it began, has no map: it keeps a plain opening and gets the end screen.
- **The cut keeps one plain shot at each end**, with the choice beside it (`intro.screen`, `outro.screen`). A tool that doesn't
  know the choice, Claude Code with the skill among them, still has a cut it can render, and going back is one press.
- **The pages are drawn twice.** Their pictures at once, for the preview, which takes seconds. The moving ones at the render,
  which takes minutes the first time; a page that says the same again is kept. The preview's map therefore stands still.
- **Their pictures follow the words.** When the user changes a title or the line under it, the page asks for new ones once the
  words are saved. That is a small job in the queue, so it waits for a recording or a render, and Claude has no part in it.
- **At the render they are segments of the flight** (`_opener`, `_outro`), made in `studio/bookends` from links to the footage
  and removed after it. A segment named `opener` is the user's own, made with the skill, and is never touched.
- **Shots are measured.** One in which the simulator held its picture goes back to Claude. When its last answer has one too, it
  stays: a shot that lags a little is better than none.
- **A busy PC gets a second try.** The browser that draws the pages may hand back unfinished pictures; the script notices and
  gives up. When a first cut's pages can't be drawn at all, the cut is made without them.
- **The product is named only when it was filmed.** With Remote Cockpit on screen the pages and the corner of the film show its
  logo. A flight without it gets a plain page with the cut's own last words.
- **The preview repeats the timing of the skill** (`core/film.ts`, `core/bookends.ts`) and the look of its strip, not its code.
  When the skill's timing changes, compare with `edit.mjs --plan`.
