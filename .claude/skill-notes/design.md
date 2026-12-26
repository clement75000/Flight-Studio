# Design notes

- Source of truth: "Design direction" in `docs/spec.md`; colours in `apps/web/src/theme.css`, sizes (spacing on a 4 px grid, corners, type, targets, layers) in `tokens.css`.
- Styles: `styles.css` lists every file and its cascade layer (base, ui, page); shared parts are in `styles/ui.css`, the frame in `styles/shell.css`, the rest beside its feature. `styles.test.ts` refuses colours and loose sizes outside the tokens, new breakpoints, physical margins, and classes or names nobody uses.
- Layout: `.stack` and `.row` (flexbox and `gap`) for one direction; grid only for real rows and columns (`.two`, card grids, tables, the room's top). Heights are shared by flexbox from `.app` down, never subtracted from the window. Pages use `@container page` (840 px: one column, 700 px: a phone), since a chat window narrows them; only the top bar uses the window's width.
- The room is neutral grey and the footage is the only colour. Yellow: Claude's proposals. Red: recording. Nothing else is coloured, errors included.
- Serve: `pnpm dev:mock`, then open the address it prints with `?key=`. Routes: `/`, `/record`, `/usage`, `/settings`, `/flight/<id>`, `/flight/<id>/cut`, `/flight/<id>/publish`.
- Audit: give the page in full and the address the server prints as `--base`, which signs in:
  `audit.mjs http://127.0.0.1:5490/record --base "http://127.0.0.1:4490/?key=<key>"`. Use `127.0.0.1`, not `localhost`.
  It measures only inside `<main>`: check the top bar by eye.
- Targets are 44 px, Mark and Stop 64 px. The cutting room fits 1440×900 without scrolling. On a phone it is for watching and notes.
- Verify: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e`.
