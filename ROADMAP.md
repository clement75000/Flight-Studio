# Roadmap

Flight-Studio's promise: **land, and a watchable first cut is waiting for your notes.** Each release adds one thing to that
and is usable on its own. The full design is in [docs/spec.md](docs/spec.md).

| Release | Theme                                            | State                     |
| ------- | ------------------------------------------------ | ------------------------- |
| **0.1** | The complete path, from recording to publish kit | Released 25 December 2026 |
| **0.2** | Live director                                    | Flown, remote not checked |
| **0.3** | Sound and Shorts                                 | In progress               |
| **0.4** | House style                                      | Built                     |

The order can change. A release has no date: it ships when everything under "Done when" is true.

## 0.1: the complete path

Released as [v0.1.0](https://github.com/clement75000/Flight-Studio/releases/tag/v0.1.0).

[v0.1.1](https://github.com/clement75000/Flight-Studio/releases/tag/v0.1.1) is the first that Hangar can install. It carries what is
built of 0.2 and 0.3 so far, which has not been checked in the simulator.

- [x] Record the game, with or without Remote Cockpit
- [x] A test take that measures freezes and sound gaps
- [x] A flight log computed from telemetry
- [x] Claude's first cut, checked by the edit engine before it is shown
- [x] A timeline editor, notes to the editor and a critic
- [x] Render and publish kit
- [x] Open sim-session folders, Sim-Pilot runs and any video
- [x] The cost of every request

**Still to check in the simulator**

- [x] A live recording of the game alone
- [ ] A live recording with Remote Cockpit paired
- [ ] Which capture method freezes less, `ddagrab` or `gfxcapture`

## 0.2: live director

The camera works while you fly, through [Shot Director](https://github.com/clement75000/Shot-Director). It only ever moves
the camera, never a flight control.

- [x] **Off, Suggest and Auto.** Suggest is the default: it offers a shot, you press Play
- [x] **Auto keeps out of your way.** It plays only when parked with the brake set, or above 1,500 ft over the ground with
      the autopilot on, and stops its shot when that is no longer true
- [x] **One key gives the view back.** Pick a view yourself and Auto stays quiet for two minutes
- [x] **A shot plan from Claude** before departure. In flight, rules on this PC decide: no delay and no cost
- [x] **Phone or tablet remote**, paired with a code, off until you turn it on
- [x] Auto's shots reach the cut as good choices, not as locked best takes
- [x] A Usage page: tokens, estimated cost and how full the plan's limits are
- [x] **Storage**: what each flight takes, and freeing the files that can be made again
- [x] **Go on with a cut made elsewhere**: a sim-session folder's `edl.json` opens in the timeline
- [x] **Conversations with Claude**: read, answer or stop each request, in windows you can hide

**Still to check in the simulator**

- [x] A flight in Suggest, then one in Auto
- [x] The autopilot is read correctly on the FlyByWire A32NX
- [ ] The remote on a real phone or tablet
- [x] The connections button, with the simulator started and closed while the app is open

**Done when** a real flight was filmed in Suggest and in Auto, Auto never moved the camera outside its limits, and the
autopilot was read correctly on the FlyByWire A32NX.

## 0.3: sound and Shorts

- [x] Music: search words from Claude, your own files, free recordings or composed samples, then one track fitted to the cut
- [x] Narration and captions: a script by Claude that you change, a voice, words on the picture and a subtitle file
- [x] Sound effects: what is missing and the words to search for it from Claude, your own files, each placed with a clip
- [x] Vertical Shorts that keep the aircraft in frame: three ideas from Claude, framed, that you change and make
- [x] A highlight: the flight in one or two minutes, a cut of its own that plays before you make it
- [x] The charts of the flight, from gate to gate: found, drawn on and shown in the film, with a page to change them

**Still to check on a PC with an NVIDIA card**

- [ ] A real flight: the stories Claude picks, and the aircraft whole in every shot of a Short
- [ ] The voices, and captions burned in, on Windows
- [ ] A Short that shows the app below the game
- [ ] The charts of a flight recorded with its positions, and the sign-in at ChartFox

**Done when** one flight gives a scored film, a highlight and three Shorts without leaving the app.

## 0.4: house style

- [x] Learns from the changes you accept, reject and make yourself
- [x] Formats you can use again, such as "airline route" or "scenic hop"
- [x] One button from landing to finished film
- [x] An opening on a map and an end screen, and a preview that looks like the film

**Done when** the first cut of a new flight needs clearly fewer notes than the same flight cut without your style.

## Not planned

- Uploading or posting for you: you publish
- Moving any flight control
- Running in the cloud: your footage stays on your PC
