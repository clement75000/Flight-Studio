# Design notes

- Source of truth: "Design direction" in `docs/spec.md`; colours in `apps/web/src/theme.css`, sizes (spacing on a 4 px grid, corners, type, targets, layers) in `tokens.css`.
- Styles: `styles.css` lists every file and its cascade layer (base, ui, page); shared parts are in `styles/ui.css`, the frame in `styles/shell.css`, the rest beside its feature. `styles.test.ts` refuses colours and loose sizes outside the tokens, new breakpoints, physical margins, and classes or names nobody uses.
- Layout: `.stack` and `.row` (flexbox and `gap`) for one direction; grid only for real rows and columns (`.two`, card grids, tables, the room's top). Heights are shared by flexbox from `.app` down, never subtracted from the window. Pages use `@container page` (840 px: one column, 700 px: a phone), since Claude's panel narrows them; only the top bar uses the window's width.
- By default the room is neutral grey and the footage is the only colour. Yellow: Claude's proposals. Red: recording. Errors have no colour. The coloured themes (ADR 0020) tint the surfaces and `accent`: the main key, the chosen one, progress. Never use `accent` for a meaning of its own: in the neutral themes it is ink.
- Icons (`shared/Icon.tsx`): `icon` on `Key`, `Panel` and a tab, or `<Icon>` in a link. Always beside words; add a drawing only for something that is pressed or gone to.
- Panels side by side: `.cards` (`.forms` when they have fields). Pages have no greatest width; only `.narrow` has, for one thing to read or answer.
- Serve: `pnpm dev:mock`, then open the address it prints with `?key=`. Routes: `/`, `/record`, `/usage`, `/storage`, `/settings`, `/flight/<id>`, `/flight/<id>/charts`, `/flight/<id>/cut`, `/flight/<id>/sound`, `/flight/<id>/shorts`, `/flight/<id>/publish`.
- Audit: give the page in full and the address the server prints as `--base`, which signs in:
  `audit.mjs http://127.0.0.1:5490/record --base "http://127.0.0.1:4490/?key=<key>"`. Use `127.0.0.1`, not `localhost`.
  It measures only inside `<main>`: check the top bar by eye.
- Tabs (`shared/Tabs.tsx`): a page that holds separate subjects shows one at a time instead of scrolling. The open one is in the address (`?part=`, and `?post=` for the kit's films), so reload, back and links work; a link to something on a tab (`/settings#spending`) names its tab in `useTab`'s `on`. A tab with something that needs the user says so (`needs`). Never for what must be seen together: the cutting room, a recording, the film with what to post. A row that filters or sets something (`role="group"`, `aria-pressed`) looks different: a sunk track, where tabs are underlined.
- Usage and Charts: tabs too. A limit that is close and a chart that is missing are said on their tab.
- Settings: one tab per subject, all of them kept on the page, so that what is typed stays. The save bar shows on every tab, and a field that can't be saved opens its own.
- One place for Claude: its panel (beside the page from 1180 px, under it below that, a sheet on a phone). The keys of a long page are in a `.foot-bar`, which stays in sight; give it no grid as its parent, or it does not stick.
- Checks and other lists show what needs doing; what is fine is folded away (`Fine`).
- Log (`flight/flight.css`): the picture and its quality on the left, the one next step and the moments on the right; the moments take the height that is left. In one column the picture sticks above them.
- The cutting room: the clip on the picture is the one that is edited, so going somewhere chooses it. Every edit is in `flight/edits.ts`, once for the keys on the keyboard and on the screen; it shows its result in the picture and says what it did, or why it did nothing. A new key goes in `use-keys.ts` and in the list of `Shortcuts.tsx`. A clip is drawn again only when it changes, never for each frame that plays.
- Publish (`flight/publish.css`): what to post stays in sight on the left, what to choose is in tabs on the right. One key stands out: the next thing to take, or what has to be made again first.
- Targets are 44 px, Mark and Stop 64 px. The cutting room fits 1440×900 without scrolling. On a phone it is for watching and notes.
- Verify: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e`.
