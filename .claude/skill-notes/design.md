# Design notes

- Source of truth: "Design direction" in `docs/spec.md`; tokens in `apps/web/src/theme.css`, styles in `app.css`.
- The room is neutral grey and the footage is the only colour. Yellow: Claude's proposals. Red: recording. Nothing else is coloured, errors included.
- Serve: `pnpm dev:mock`, then open the address it prints with `?key=`. Routes: `/`, `/record`, `/settings`, `/flight/<id>`, `/flight/<id>/cut`, `/flight/<id>/publish`.
- Targets are 44 px, Mark and Stop 64 px. The cutting room fits 1440×900 without scrolling. On a phone it is for watching and notes.
- Verify: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e`.
