# 0003: The recorder is its own process

A flight can't be flown again. The recorder is detached from the server, ends on a `STOP` file and writes its state
every second, so the page or the server can go away. Matroska clusters are flushed every second: a crash loses about a
second. With Remote Cockpit, the recorder runs the skill's `run-step.mjs --record` and adds telemetry beside it.

Windows may refuse to replace `recording.json` for a moment. A missed second does not matter, but without the last word a
good take counts as lost: the recorder tries that one again for 15 seconds before it ends.
