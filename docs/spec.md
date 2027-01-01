# Flight-Studio: an AI cinema studio for your own flights

## Context

`sim-session` records a flight well, but it is driven by chat, JSON files and command lines, and it only works with Remote Cockpit open. Editing (`studio`), music and publishing are separate skills used the same way. Flight-Studio puts them behind one local web app: record a flight you fly, with or without Remote Cockpit, let Claude find the story and make the first cut, fix it on a timeline, then render and get the publish kit.

**Your choices**

- Separate sibling of Sim-Pilot, whose finished runs can be opened here for editing.
- AI director with Off / Suggest / Auto modes, starting on Suggest.
- Complete path first.
- Name: Flight-Studio.

**What I found that shapes the design**

| Finding                                                                                 | Consequence                                                             |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `run-step.mjs` always opens Remote Cockpit and loads Playwright from its checkout       | Recording without the app needs its own recorder                        |
| `compose.mjs` skips any take without an app video                                       | App-less takes go through `import.mjs` (picture and sound joined first) |
| Your 25 Dec flight: sound perfect (0 gaps), picture 393 freezes, 75 s frozen in 100 min | Recording health is a headline feature, shown before, during and after  |
| ffmpeg 9.1 here has `gfxcapture` (captures one window) and `whisper`                    | Possible smoother capture, to be measured; offline speech search        |
| `node-simconnect` (LGPL, already in Remote Cockpit) supports client data                | Telemetry and Shot Director control from Node, no SDK DLL               |
| 4-core i7, GTX 1660 Ti                                                                  | No AI, proxy or render work while recording                             |
| App-Installer only accepts public repos                                                 | Flight-Studio ships its own release zip, laid out so it can join later  |

## Product

**One promise:** land, and a watchable first cut is waiting for your notes.

### Release 0.1 (this build): the complete path

1. **Record.**
   - Choose _Game only_ or _Game + Remote Cockpit_.
   - Preflight checks: simulator, monitor, sound device with a live level, encoder, free disk space, Remote Cockpit paired.
   - A 10-second test take is measured for freezes and sound gaps before the real one.
   - While recording: elapsed time, phase, health, disk left, **Mark this moment**, Stop.
2. **Flight log.** After Stop, the app joins telemetry, app inputs, Shot Director takes, camera cuts and spoken lines into one list of moments: pushback, rotation, touchdown rate, best takes, problems. This part is computed, not guessed.
3. **AI first cut.** It starts by itself when a recording has ended, and a critic follows. Settings and Record can turn off either, or have the film rendered at once ([0010](adr/0010-after-landing.md)).
   - Claude reads the log and contact sheets, scores the moments, and proposes a story and an edit list.
   - The app runs `edit.mjs --plan` on it and returns any errors to Claude, up to 3 times. Only a cut that passes is shown.
   - Every clip says why it is there.
   - It opens on several spectacular shots and the route on a map, and closes on an end screen. Claude chooses the shots; the route comes from the recording. An older cut gets both from "Edit clip", and there the shots can be changed or left out ([0025](adr/0025-opening-and-end-screen.md)).
   - Before it, Claude finds the **charts** of the flight from gate to gate: it reads on the footage what was flown, finds the official charts, and says where the route and the runway lie on them, or the stand on an airport's chart. The first cut has them. The Charts page corrects, replaces, removes and adds, charts saved in the flight's `assets/charts` are taken in by themselves, and a ChartFox account can be connected to compare, with a client ID, and its secret if it has one, entered once and kept encrypted ([0018](adr/0018-charts.md)).
4. **Cut.**
   - Timeline editor: trim, split, reorder, titles, notes, app inset, best takes locked whole, undo/redo. It can be hidden to give the rest of the page its height; the device remembers it.
   - **Notes to the editor**: "shorter taxi", "more exteriors in the climb". Claude's answer appears as a proposed change on the timeline, to accept or reject clip by clip. The sounds the user added, the highlight and the Shorts can be changed the same way. A proposal rejected whole can be brought back until there is another.
   - The preview shows the film as it will be rendered: dissolves, progress strip, logo, opening and end screen. Only the map stands still in it.
   - **Before and After**: a proposal plays in the film, with its clips marked in yellow, before anything is accepted.
   - **Critic**: a second pass that looks at frames of the film, flags dull stretches, unexplained steps and weak openings, and proposes the changes that fix them.
   - **House style**: a text of the user's own, sent with every cut, note and critique. After three choices on a flight, Claude may suggest a new one from what was accepted, rejected and changed by hand. The last is the difference between the cut and `studio/by-claude.json`, the cut as Claude left it.
   - **Formats**: kinds of film the user makes again and again, in words. One is chosen on Record or with the first cut, and the shape of a film they like can be kept as another ([0019](adr/0019-formats.md)).
5. **Music**, if the user wants it. Claude says what would fit and gives words to search with. The user adds files in the app or in the flight's folder, searches free music, or has samples composed, listens, and ticks any number of them. Claude chooses which one carries which part of the flight, and they are cut and joined at the render ([0012](adr/0012-music.md)). **Effects** are the user's own files too: Claude chooses where each plays and which piece of it, and the mix cuts or repeats it ([0015](adr/0015-sound-effects.md)). **Narration and captions** are on the same page: Claude writes lines that belong to clips, the user changes them and has them spoken, and chooses which words stand on the picture ([0014](adr/0014-narration-and-captions.md)).
6. **Render.** Queue with real progress, resumable, blocked while recording.
7. **Shorts**, if the user wants them. Claude proposes three vertical stories from all the footage, and reads the place of the aircraft in each shot so that it stays whole. The user changes words, times and frames over a still, and makes the videos they like, with the music of the film ([0016](adr/0016-shorts.md)). A **highlight** is on the same page: the flight in one or two minutes, a cut of its own that plays from the previews before it is made ([0017](adr/0017-highlight.md)).
8. **Publish kit.** Thumbnails, titles, description, chapters and tags from the `studio` skill, with their length limits, for each finished video: the film, the highlight and the Shorts ([0026](adr/0026-kit-for-every-video.md)). The page is a desk to post from: the film with its thumbnail and title, and what to take along in the order YouTube asks for it, stay beside the choices, which are in tabs: three columns that fit the window from 1440×900. The user chooses a title and a thumbnail (Claude's pick until then, or a title of their own and pictures the app makes with their words, [0027](adr/0027-pictures-with-your-words.md)) and fills in what only they know; a text with blanks still open, a film older than its cut and a kit older than its film are pointed out; the chosen title and thumbnail are kept in the video's own `publish/<id>.json`, which the other apps can read, and the rest in `studio/kit.json` ([0029](adr/0029-one-file-for-each-video.md)). The app never uploads: the user marks each video as posted, with its address if they like. How far each video of every flight is, from the footage to the site, shows on Flights under Progress ([0028](adr/0028-route-of-a-flight.md)).
9. **Open other footage.** Existing sim-session folders, finished Sim-Pilot runs, or any video file.
10. **Costs in sight.** Tokens and estimated cost per request and per flight, model and effort for each kind of work, optional limit. The Usage page adds them up from each flight's `studio/spent.jsonl`, over a time that is compared with as long a time before it, and for one flight, kind or model alone; deleting a flight takes its numbers with it, as there is no other ledger ([0002](adr/0002-files-are-the-truth.md)). How full the plan is comes from Claude Code's `rate_limit_event` lines, kept with the time they were seen in `limits.json` in the app's data folder. Optional monthly amount: it warns, and never blocks.

### Later releases

| Release              | Adds                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| 0.2 Live director    | Suggest and Auto modes, tablet/phone remote with pairing, shot plan written by Claude before the flight        |
| 0.3 Sound and Shorts | Music samples to pick from, narration, captions, effects, vertical Shorts with aircraft framing, highlight cut |
| 0.4 House style      | Reusable formats, one-button "make the film"                                                                   |

**Live director safety (0.2).** It only moves the camera, never a flight control.

- Claude plans shots before departure; in flight a small local rule engine decides, so there is no AI delay or CPU load.
- _Auto_ plays only when parked with the brake set, or airborne above 1,500 ft AGL with the autopilot on. Never on taxi, takeoff roll or short final.
- One key gives the view back. If you pick a view yourself, Auto stays quiet for 2 minutes.

## Design direction

- **Idea.** Colour-grading rooms are painted neutral grey so the picture is judged correctly. By default the interface does the same: neutral greys, and the footage is the only colourful thing on screen.
- **Signature element: the flight is the shape.** A flight's altitude over time is the top edge of its picture ([0024](adr/0024-shape-of-the-flight.md)). On Flights the first flight fills the page under its own climb, cruise and descent, with its name and next step in the sky before the climb. In the cutting room every clip is a slice of footage as high as the aircraft was, from one edge of the window to the other. Until a film is rendered, the Publish page shows the flight the same way where the film will be. On every page of a flight its shape is behind the flight's name and pages, in the bar. The whole flight is its second view, where what the film leaves out is dim. A long film has more clips than a timeline can name, so they are also a list, by phase.
- **Palette.** Suite `#2B2D2F`, Panel `#383B3D`, Well `#1E2021`, Ink `#ECEDEB`, Quiet `#AEB3B4`. **Grease-pencil yellow `#F2C230`** only for Claude's proposals; **red `#E5484D`** only for recording. Contrast is tested.
- **Themes.** Suite is the default. Night, Light and High contrast are neutral too; System follows the device. Blue hour, Cockpit, Taxiway, Dusk, Sky and Dawn are coloured: one hue and one accent each, never near yellow or red ([0020](adr/0020-coloured-themes.md)). The picture stays on black in all of them. The choice is kept per device.
- **Layers.** The bar, the flight's own bar, the page and its panels each have their tone and an edge. Pages are a filled key in the bar, parts of a page are underlined tabs, and what filters is one sunk key with several positions.
- **Room.** A page is as wide as the window. Its panels go side by side as room allows; lines of words stay under 70 characters.
- **Icons.** One set of line drawings, always with words, on what is pressed or gone to. Where room is short the words stay and the icon goes.
- **Type.** Archivo (OFL) alone: large and narrow for the name of a flight and the title of its film, normal width for text, semi-condensed with tabular figures for times.
- **Tabs, not long pages.** Separate subjects of a page (Settings, Usage, Charts, Sound, Shorts, what to choose before posting) are tabs, and the open one is in the address. A tab with something that needs the user says so.
- **Words.** Plain and sentence case: "Make a first cut", "Give the view back".

```
Flights  Lisbon to Madeira  Log Charts [Cut] Sound Shorts Publish     $ used
+-------------------------+------------------+-----------------------------+
|                         | [Clips 50] Edit  | [2 changes]  Chat  Earlier  |
|        picture          | Takeoff          | [x] shorter taxi     Show   |
|                         | [#] Rotation 0:28| [x] a title          Show   |
| Previous Play Next 0:03 | Climb            |                             |
| -1s 0:42 1:10 +1s Split | [#] Wing     0:12| [Accept 2]  [Reject all]    |
+-------------------------+------------------+-----------------------------+
| [The film|Whole flight] [Before|After]         Saved  Zoom  Shortcuts    |
| 0:00      0:30      1:00      1:30      2:00      2:30      3:00         |
|                       ____/~~~~~~~~~~~~~~~~\____                         |
| [gate][taxi][takeoff ][ climb  ][ cruise ][descent ][ land ]             |
+--------------------------------------------------------------------------+
```

Record is usable at arm's length: 44 px minimum targets, 64 px for Stop and Mark. The editor is fully keyboard-driven (J/K/L, I/O, split, undo) and respects reduced motion. On phones, Record, Log and Publish work; Cut is view-only. While recording, a paired device keeps its screen on.

## Architecture

TypeScript monorepo (pnpm, strict), same conventions as Remote-Cockpit, all rights reserved. No native modules.

| Part             | Job                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`  | Pure logic: zod schemas (session, telemetry, moments, edit list), phase detection, edit-list operations and undo, proposal diffs |
| `packages/sim`   | `node-simconnect` adapter: 1 Hz telemetry and events; mock flight for development                                                |
| `packages/media` | ffmpeg jobs, capture, proxies, thumbnails, waveforms, wrappers around the skill scripts                                          |
| `apps/recorder`  | Separate process with the `STOP`-file protocol, so a recording survives a server crash or restart                                |
| `apps/server`    | Fastify on `127.0.0.1:4480`: REST, one event stream, video ranges, job queue, Claude runner                                      |
| `apps/web`       | React 19, Vite, TanStack Query (server data), Zustand (editor state)                                                             |

- **Files are the truth, no database.** Each flight keeps the skill's own layout (`session.json`, `marks.jsonl`, `logs/`, `video/<take>/`, `edl.json`, `publish/`) plus `logs/<take>.telemetry.jsonl` and `studio/` for the app's own data. The same folder still works from Claude Code.
- **With Remote Cockpit**, the app starts the skill's `run-step.mjs --record --session <flight>` and adds telemetry beside it. This needs the Remote-Cockpit checkout, which you have.
- **Without it**, `apps/recorder` captures game and sound with the same settings. `ddagrab` stays the default; `gfxcapture` replaces it only if the freeze measurement is better.
- **Skills are called, never copied.** They are found in the plugin cache or a `Claude-Skills` checkout.
- **Claude runs through Claude Code** with your account, as in Sim-Pilot; no API key. The first cut, notes and the critic may only read the flight's files; the publish step gets a fixed list of commands ([0004](adr/0004-claude-through-claude-code.md)). In a conversation the user chooses what Claude may do: off, ask first, or on ([0023](adr/0023-what-claude-may-do.md)). Answers are checked against schemas.
- **One heavy job at a time**, and none while recording.
- **Security.** Local only, session cookie, Host and Origin checks, arguments passed as arrays, file access confined to the flights folder.

**Reuse**

| Existing file                                                                  | Used for                                                                                                                 |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `Sim-Pilot/simpilot/claude.py`                                                 | Model for the runner: detached process, resume, refusals, running-total costs, finding `claude` in the VS Code extension |
| `Sim-Pilot/simpilot/{publish,skill}.py`                                        | Reading the publish kit, finding the skills                                                                              |
| `sim-session/scripts/{shot-director,check-take}.mjs`, `audio_rec.py`           | Shot Director takes, health measurement, sound                                                                           |
| `studio/scripts/{compose,import,edit,dropouts,speech,sheet,thumb,publish}.mjs` | Segments, render, sound repair, speech, contact sheets, kit                                                              |
| `Remote-Cockpit/eslint.config.js`, CI and hooks                                | Layer boundaries, colour rule, checks                                                                                    |

## Build steps

1. **Repository.** Create the private `clement75000/Flight-Studio`, licence, README, CLAUDE.md, CI, Dependabot, and skill notes for `ui:design` and `ui:verify`. Commit this plan as `docs/spec.md`, with short ADRs.
2. **Core.** Schemas, phases, moments, edit-list operations, with tests. The generated edit list must pass `edit.mjs --plan`.
3. **Record.** Telemetry, recorder, preflight, test take, health, `run-step` integration.
4. **Library and log.** Import paths, proxies, thumbnails, waveform, flight log.
5. **Claude.** Runner, first cut, notes, critic, costs, with a fake Claude for tests.
6. **Interface.** Design system first, then Record, Log, Cut, Publish and Settings. Use `frontend-design`, then `ui:design` review and `ui:verify` at every size; fix all critical findings.
7. **Render and publish kit.**
8. **Quality pass.** `code-review`, `simplify` and `security-review`, then fixes.
9. **Deploy.** Push, green CI on `main`, tag `v0.1.0`. The release workflow builds `flight-studio-0.1.0-win-x64.zip` with the official signed `node.exe` and a `.cmd` launcher; ffmpeg comes from winget. Install that zip on this PC and start it.

My working time for 0.1 is roughly 1 to 2 hours including builds, test renders and CI, plus your test flight.

**Not touched:** Remote-Cockpit, Sim-Pilot, Shot-Director and Claude-Skills. If a skill needs a fix (likely `compose.mjs` accepting takes without an app), I will propose it as a separate PR.

## Verification

- **Automated:** lint, typecheck, unit tests (≥ 80 % on core), and Playwright on isolated ports with the mock flight, a generated sample video and the fake Claude: record, log, first cut, edit, note accepted, render, publish kit.
- **Recovery:** kill the server mid-recording; the take must finish and reappear. Fill-disk and simulator-closed cases show clear messages.
- **Real footage:** copy about 10 minutes of the 25 Dec flight into a test project, never editing the original. Run the real first cut with your Claude account, one note and a real render, then check frames, sound and chapters.
- **Sim-Pilot:** open the Horseshoe Bend run read-only and preview it.
- **Capture:** compare `ddagrab` and `gfxcapture` for freezes and CPU.
- **Installed release:** start the published zip, not the checkout, and repeat the main path.
- **Needs you:** MSFS running with a flight loaded, for one short recording without Remote Cockpit and one with it (6-digit pairing code). Until then I will report live recording as untested.

## Risks

- **Freezes may come from the simulator itself.** The app will show whether the capture or MSFS caused them; it cannot fix the second.
- **MSFS 2024:** the skill only looks for Shot Director's log in MSFS 2020 folders. Recording should work in 2024, but take detection there is unconfirmed.
- **Claude usage** counts against your plan. Contact sheets are capped per flight, and the measured cost of the first real cut will be in my report.
