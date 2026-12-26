# Flight-Studio

An AI cinema studio for the flights you fly in Microsoft Flight Simulator. Record a flight, with or without
[Remote Cockpit](https://github.com/clement75000/Remote-Cockpit). Claude offers choices at every step: the shots to film,
the film a flight could become, what to change in the cut, how to present it. You pick one, add your own touch or bring your
own idea. Then you render the film and get its thumbnails, titles, description and chapters.

It runs on your own PC. Your films are never uploaded for you. To offer ideas and to do what you ask, Claude is sent the log of
a flight, and small pictures of it, through Claude Code with your account. Under **Settings** you can turn off **Offer ideas
by itself**: then nothing is sent until you ask.

Making the publish kit lets Claude run the studio skill's scripts (`node`, `python`, `ffmpeg`) on your PC. That is as much
trust as running the skill yourself: it is not a sandbox. The other requests can't run anything.

## Install (Windows)

1. Install what it works with:
   - ffmpeg: `winget install --id Gyan.FFmpeg -e`
   - [Claude Code](https://claude.com/claude-code), signed in, with the media skills: `/plugin marketplace add clement75000/Claude-Skills`, then `/plugin install media@claude-skills`
   - Python, for the game's sound. The app shows the one command to run.
2. Download `flight-studio-<version>-win-x64.zip` from the releases, unpack it, and start `Flight-Studio.cmd`.
3. The page opens and asks where to keep your flights. **Settings** lists anything still missing.

An NVIDIA graphics card is needed to record and render.

## Use

1. **Record**: choose what to film, run the 10-second test, start, and fly. Press **Mark this moment** when something good happens.
2. **Log**: everything the studio measured. Choose one of the three films Claude offers, or write your own idea.
3. **Cut**: each clip says why it is there. Shots you set up in Shot Director stay whole unless you let them go.
   Keys: Space or K/L play, J back, I/O set the edges, S split, Delete remove, Alt+arrows move, Ctrl+Z undo.
   **Your editor** has ideas for what to do next, and answers each note with ways to choose from.
4. **Publish**: render, choose an angle, then make the publish kit and copy its texts.

The button at the top right says what Flight-Studio is connected to: press it to see each connection, and what to do when
one is missing. The one beside it fills the screen (Alt+Enter).

### What Claude uses

**Usage** adds up the tokens and the estimated cost of your requests by day, flight, kind and model, and shows how full your
Claude plan was when Claude Code last told. Costs are estimates at API prices; with a Claude subscription, the use counts
against your plan rather than being billed. Under **Settings** you can limit what one request may cost, and be told when a
month passes an amount. The numbers live in the flights: deleting a flight takes its numbers with it.

### Space on the disk

**Storage**, from the Flights page, shows what each flight takes. **Free up** removes the files used for editing, which the
app can make again from the recording; it never removes a recording, a cut or a film. **Delete this flight** moves it to the
Recycle Bin, and says first when it holds the only copy of a recording. Footage opened from the same disk takes no extra
space; from another disk it is copied, and you are told how much before.

### Talk with Claude

**Chats** in the top bar lists every request made for a flight: what was asked, what Claude did, its answer and the cost.
Open one to follow it or to write a reply, or ask a new question. The windows are docked on the right. **Hide** folds them
away behind the edge, and doesn't stop the work. A reply can't run anything on your PC. When it changes the film, you get a proposal to accept or
reject. Conversations are kept in the flight's folder, under `studio/chats`.

### The camera while you fly

With [Shot Director](https://github.com/clement75000/Shot-Director) in the simulator, Flight-Studio can film the outside
shots. It only moves the camera, never a flight control. Choose on the Record page:

- **Off**: you move the camera.
- **Suggest**: it offers up to three shots, and you press the one you want.
- **Auto**: it plays shots by itself, only when parked with the brake set, or above 1,500 ft over the ground with the
  autopilot on.

**Give the view back** ends a shot at once. If you pick a view yourself, Auto leaves you alone for two minutes. Before you
leave, Claude can offer three shot plans for the flight. In the air nothing is asked of Claude: rules on your PC follow the plan.

To keep these keys on a phone or tablet, open **Settings**, turn on **Phone or tablet** and press **Show a code**. Windows
may ask about the network: allow private networks only. The page isn't encrypted, so use it only on a network you trust.

**Settings**, under **Appearance**, has the themes: System, Suite (neutral grey), Night, Light and High contrast. Each device
keeps its own, so a phone can be on Night while the PC is not: its choice is at the bottom of its page.

**Open footage** brings in a sim-session folder, a finished Sim-Pilot run or any video. The originals are only read.
A folder that was already edited with the studio skill brings its cut (`edl.json`) too, with its title sequences and pictures; the
Cut page says what doesn't carry over. For a flight that is open already, the Log page offers it. The cut you had is kept.

Closing the page or the app never ends a recording. Open it again to stop.

## Develop

```sh
npx pnpm@12.21.0 install
npx pnpm dev:mock   # pretend simulator, skills and Claude: http://127.0.0.1:5490
npx pnpm dev        # the real ones: http://127.0.0.1:5480
npx pnpm lint && npx pnpm typecheck && npx pnpm test && npx pnpm e2e
```

See the [roadmap](ROADMAP.md), [the spec](docs/spec.md) and the [decisions](docs/adr/). GPL-3.0-only; [third-party notices](THIRD-PARTY-NOTICES.md).
