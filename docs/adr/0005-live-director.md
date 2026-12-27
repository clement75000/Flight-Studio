# 0005: Rules on this PC direct the camera, and Claude only plans

The live director plays camera moves through Shot Director's own data link. It sends `play` and `stop`, and nothing that
moves a flight control.

- **Claude plans before the flight, never during it.** In the air a small set of pure rules (`core/src/director.ts`) picks
  the shot: no delay, no cost, and every limit can be tested.
- **Auto has fixed limits**: parked with the brake set, or above 1,500 ft over the ground with the autopilot on. Its shot is
  stopped when that ends. Flight data older than a few seconds counts as none.
- **When in doubt, Auto waits.** FlyByWire's aircraft don't use the simulator's autopilot, so anything that looks like an
  A320 or A380 is judged by FlyByWire's own variables. On the default A320neo Auto therefore never plays in the air.
  The parking brake is the exception: the simulator's own stays at 0 on FlyByWire's A320, and is the only one on the
  default A320neo, so on these types either one counts as set.
- **It lives in the server, not in the recorder.** If the app closes, the recording goes on, no new shot starts, and Shot
  Director ends the last one and gives the view back.
- **Auto's shots are not best takes.** The media skill locks every finished shot into the cut. Those Auto played are
  marked down to good footage, or an hour of Auto would become an hour of film.
