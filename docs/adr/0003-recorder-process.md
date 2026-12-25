# 0003: The recorder is its own process

A flight can't be flown again. The recorder is detached from the server, ends on a `STOP` file and writes its state
every second, so the page or the server can go away. Matroska clusters are flushed every second: a crash loses about a
second. With Remote Cockpit, the recorder runs the skill's `run-step.mjs --record` and adds telemetry beside it.
