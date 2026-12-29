# Flight-Studio

An AI cinema studio for the flights you fly in Microsoft Flight Simulator. Record a flight, with or without
[Remote Cockpit](https://github.com/clement75000/Remote-Cockpit). When you land, Claude finds the story and makes a
first cut. You fix it on a timeline or by telling your editor what to change, then render the film and get its
thumbnails, titles, description and chapters.

It runs on your own PC, and never posts anything for you. When you ask Claude for something, and after a landing unless you
turn that off, small pictures and the log of that flight are sent through Claude Code, with your account.

Making the publish kit lets Claude run the studio skill's scripts (`node`, `python`, `ffmpeg`) on your PC. That is as much
trust as running the skill yourself: it is not a sandbox. The other requests can't run anything.

## Install (Windows)

With [Hangar](https://github.com/clement75000/Hangar), open **Flight Studio** and press **Install**. It shows what is missing,
starts the app, updates it and pairs your other devices. **Development** is the newest state of `main`.

Without Hangar:

1. Install what it works with:
   - ffmpeg: `winget install --id Gyan.FFmpeg -e`
   - [Claude Code](https://claude.com/claude-code), signed in, with the media skills: `/plugin marketplace add clement75000/Claude-Skills`, then `/plugin install media@claude-skills`
   - Python, for the game's sound, for music and for a voice: `winget install --id Python.Python.3.13 -e`. Then press **Set up** beside each under **Settings**.
2. Download `flight-studio-<version>-win-x64.zip` from the releases, unpack it, and start `Flight-Studio.cmd`.
3. The page opens and asks where to keep your flights. **Settings** lists anything still missing.

An NVIDIA graphics card is needed to record and render.

## Use

1. **Record**: say what the film is about, run the 10-second test, start, and fly. Press **Mark this moment** when something good happens.
   After you stop, Claude makes a first cut, and a critic proposes changes. **When you land** sets how far that goes: up to **The finished film**, which goes from landing to a rendered film without a click.
2. **Log**: everything the studio measured. If there is no cut yet, press **Make a first cut**.
3. **Charts**: Claude reads in the footage what you flew, finds the official charts from gate to gate and has your route drawn
   on them. Correct a runway, replace a chart or add your own: one saved in the flight's
   `assets/charts` folder is taken in by itself. They are for the film and flight simulation only.
4. **Cut**: each clip says why it is there. Shots you set up in Shot Director stay whole unless you let them go.
   Play Claude's changes with **Before** and **After**, then accept the ones you like.
   Keys: Space or K/L play, J back, I/O set the edges, S split, Delete remove, Alt+arrows move, Ctrl+Z undo.
5. **Music**, if you want it: Claude says what would fit and gives you words to search with. Add your own file, search free
   music or have samples composed, then listen and choose.
   **Effects** work the same way: Claude says which sounds are missing, and you add the files.
   **Narration** is on the same page: Claude writes a few lines, you change them, and a voice speaks them. Their text is sent
   to Microsoft when you ask for the voice.
6. **Shorts**, if you want them: Claude finds three small stories in the footage and frames each shot on the aircraft.
   Change the words, the times or the frame, then make the videos. **Highlight**, on the same page, is the flight in one
   or two minutes.
7. **Publish**: render, then make the publish kit, choose a title and a thumbnail, and copy the texts.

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

**Claude** in the top bar opens one panel: the changes that wait for you, the conversation, and the earlier ones, with what
was asked, what Claude did, its answer and the cost. Hiding the panel doesn't stop the work. Claude can look things up on the web, and links the pages it used. It can read the files of the flight you talk about, such as the logs, and asks you before each one. Ask it to install a tool the app is missing (ffmpeg, the media skills, the sound recorder, music and the voice), and the app does that after its answer; Claude runs no commands of its own. When a reply changes the film, the sounds you added to it, its highlight or its Shorts, you get a proposal to accept or
reject. Conversations are kept in the flight's folder, under `studio/chats`.

**Model** and **Effort**, under **Settings**, say which Claude works for you and how hard it thinks. Each kind of work may
have its own: a small model for replies, a large one for the first cut.

**What Claude may do in a conversation**, under **Settings**, sets the web, the files and installing to **Off**, **Ask me** or
**On**. When Claude asks, the question waits in the conversation for five minutes, on every device you paired.

Under **Settings**, **Your house style** says how your films should feel. Claude reads it before every cut, note and
critique. After three changes accepted, rejected or made yourself on a flight, it can suggest a new text from what you chose.

**Formats** are kinds of film you make again and again, such as **Airline route** or **Scenic hop**. Choose one on the Record
page or with a first cut, and change them under **Settings**. To make a format of a film you like, choose **Keep as a format**
on the flight's Log page.

### The camera while you fly

With [Shot Director](https://github.com/clement75000/Shot-Director) in the simulator, Flight-Studio can film the outside
shots. It only moves the camera, never a flight control. Choose on the Record page:

- **Off**: you move the camera.
- **Suggest**: it offers a shot, and you press **Play this shot**.
- **Auto**: it plays shots by itself, only when parked with the brake set, or above 1,500 ft over the ground with the
  autopilot on.

**Give the view back** ends a shot at once. If you pick a view yourself, Auto leaves you alone for two minutes. Before you
leave, Claude can write a shot plan for the flight. In the air nothing is asked of Claude: rules on your PC follow the plan.

To use the app from a laptop, phone or tablet at home, open **Settings**, turn on **Remote access** and press **Show a code**, or do it in Hangar. Windows
may ask about the network: allow private networks only. The page isn't encrypted, so use it only on a network you trust.
A paired device has the whole app; folders and remote access itself are changed on the PC. On a phone the cut is for watching.

**Settings**, under **Appearance**, has the themes. System, Suite, Night, Light and High contrast are neutral, to judge the
colours of your film. Blue hour, Cockpit, Taxiway, Dusk, Sky and Dawn are coloured. Each device keeps its own, so a phone
can be on Night while the PC is not.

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

See the [roadmap](ROADMAP.md), [the spec](docs/spec.md) and the [decisions](docs/adr/).

All rights reserved: the code is public to read, not to copy or reuse. See [LICENSE](LICENSE) and the [third-party notices](THIRD-PARTY-NOTICES.md).
