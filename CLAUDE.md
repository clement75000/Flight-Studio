# CLAUDE.md

Flight-Studio records MSFS flights and edits them into films with Claude. One local Node server, one web page, one
separate recorder process. TypeScript, pnpm, no database. Spec: `docs/spec.md`; decisions: `docs/adr/`.

## Commands

`pnpm dev:mock` (page :5490, server :4490), `pnpm dev` (:5480, :4480), `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm test:coverage`, `pnpm build`, `pnpm e2e` (builds first; port 4491, or `E2E_PORT`), `pnpm run package` (release zip).
One test file: `pnpm vitest run apps/server/src/path.test.ts`. pnpm is pinned in `package.json`; `npx pnpm@<version>` works.

## Map

- `packages/core`: pure. Schemas, what Claude may do and with which model (`may.ts`), phases, moments, a flight's outline and picture (`cover.ts`), the cut (`edl.ts`), proposals, publish copy, the live director's rules (`director.ts`). Shared with the web app.
- `packages/sim`: SimConnect telemetry, Shot Director's data link and camera moves. `packages/media`: ffmpeg, capture, health, calls to the skill scripts.
- `apps/recorder`: films one take. Ends on a `STOP` file in the flight's folder; writes its state to `recording.json`.
- `packages/core/src/film.ts` places clips on the film with the timing of the skill's `edit.mjs` (dissolves, camera changes, shots under a second), and `bookends.ts` the opening and the end screen with that of `bookends.mjs`. When that script's timing changes, change it too and compare with `edit.mjs --plan`.
- `apps/server`: `flights.ts` (folders), `bring-cut.ts` (a cut made elsewhere; what came along is listed in `studio/brought-in.json` and is never the app's to delete), `jobs.ts` (queue), `studio.ts` (work behind each button), `sound.ts` (music: what there is to choose from, the mix at the render, ADR 0012), `narration.ts` (the voice and the words on the picture; only the user's button sends text to the voices, ADR 0014), `effects.ts` (the sound effects: ideas, the user's files, where they play, ADR 0015), `bookends.ts` (the opening on a map and the end screen, made with the skill's `bookends.mjs`: pictures for the preview, segments `_opener` and `_outro` only during a render, ADR 0025), `shorts.ts` (vertical Shorts; `windowOf` in core repeats the framing of the skill's `short.mjs`; its logo and end screen are drawn by `media/short-pages.ts`, ADR 0016), `highlight.ts` (a second, short cut of the flight, ADR 0017), `charts.ts` (the charts of the flight: read, found, drawn, ADR 0018), `chart-folder.ts` (files the user put in `assets/charts`), `chartfox.ts` (the user's ChartFox account; its charts are for looking at, never for the film), `vault.ts` (what must stay secret, sealed by Windows for the user's account; never in plain text), `made.ts` (whether those videos are up to date), `kit.ts` (the publish kit: which videos it has, which it lacks, ADR 0026), `kit-pictures.ts` (thumbnails with the user's own words, made with the skill's `thumb.mjs` without Claude, ADR 0027), `landing.ts` (what runs by itself after a recording, ADR 0010), `claude.ts` (runs Claude Code), `gate.ts` (what Claude asks before it uses a tool in a conversation, ADR 0023), `chats.ts` (conversations, ADR 0007), `prompts.ts`, `http.ts`, `usage.ts` (what Claude used, the plan's limits), `director.ts` (runs the live director), `remote.ts` (the server for paired devices: the main server's port, on the PC's network addresses, ADR 0011), `setup.ts` (the Set up button, and the parts asked for in the chat: `media/install.ts` runs winget and Claude Code's plugins, `media/python.ts` makes the Python folders, ADR 0021 and 0022), `storage.ts` (sizes, freeing space, deleting a flight: ADR 0008), `cover.ts` (a flight's large picture, made when asked for, ADR 0024), `room.ts` (does it fit), `links.ts` (what is connected; its light link to the simulator exists only while a page is open and nothing is recorded).
- `apps/web`: `flight/player.ts` plays the cut from preview copies; `flight/editor.ts` holds the cut, undo and autosave; `shared/server-link.ts` follows the server and comes back by itself; `topbar/` is the bar's right end; `chat/ClaudePanel.tsx` is the one place for Claude: what waits, the conversation, earlier ones; `flight/review.ts` plays a proposal (to the film, the highlight or the Shorts; `core/short-changes.ts` has the rules of the last) before it is accepted; `shared/sky.ts` turns a flight's altitude into the shape of its picture; `shared/slots.ts` lets a page fill the top bar and the room under Claude's panel; `flights/words.ts` says what comes next for a flight.
- `tests/fakes`: stand-ins for the skills, Python (`python.mjs`) and Claude Code. Keep their arguments and messages equal to the real ones.

- `hangar.json`: how [Hangar](https://github.com/clement75000/Hangar) installs, starts and pairs the app. Hangar reads the `… is running. Open <address>` line and calls `/api/hangar`: change them together with it. `tests/hangar.ps1` checks the built zip; `dev-build.yml` publishes it on every push to `main`.

## Rules

- Layer boundaries are linted (ADR 0001). The web app imports only `core`.
- The media skills are called, never copied or changed. A flight folder must keep working from Claude Code.
- Nothing heavy runs while recording. Never write to footage opened from elsewhere: files may be hard links to the user's originals, so replace, never write in place.
- Only names in `madeAgain` (`core/storage.ts`) are ever removed to free space (ADR 0008). A new file the app can make again is added there, with its test.
- Claude gets the least it needs per step (`argsFor`), and every answer passes a schema. Proposals change nothing until accepted. What runs after landing takes each step off its list before it asks Claude, so nothing is paid for twice. A chat reply or a note gets the contact sheets and what the user allows under Settings (`may`), never a command or a file to write; `gate.ts` says yes or no to each use, and fails closed (ADR 0023). To install a missing part it names one of `SETUPS`, and the app does it (ADR 0022).
- Never upload or post anything.
- The live director only moves the camera. Auto fails closed: unknown or old flight data means it waits (ADR 0005).
- The main server stays on 127.0.0.1. Paired devices get every route in `appRoutes`, over plain HTTP at home; one that belongs to the PC goes under `onPc` (ADR 0009).
- Colours live only in `apps/web/src/theme.css`: yellow is Claude's proposals, red is recording, `accent` is the main key and what is chosen (ADR 0020). Every theme has the same names; contrast is tested in each. `shared/theme.ts` chooses one, and `public/theme.js` does the same before the first paint. Icons come from `shared/Icon.tsx`, always beside words.
- Spacing, corners, type sizes, targets and layers come from `apps/web/src/tokens.css`; a new style file is listed in `styles.css`. Rows and stacks are flexbox with `gap`, grid is for two dimensions, pages respond to `@container page`. `styles.test.ts` checks it; more in `.claude/skill-notes/design.md`.
- Words on screen: plain, sentence case, no jargon. Errors say what happened and what to do.
- Conventional Commits with a scope. `main` is the only lasting branch: branch from it, PR to it, and merge only when CI is green. A release is a version bump in `package.json` merged to `main`: `release.yml` then tags and publishes it, so bump it only when the user asks for a release.
