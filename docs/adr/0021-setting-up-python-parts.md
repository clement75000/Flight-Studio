# 0021: The app sets up its own Python parts

Changed by [0022](0022-chat-installs-and-browses.md): the chat may start it too, and Python is installed when there is none.

The sound recorder, and music with the voice, need a few Python packages. They were set up by pasting a line into
PowerShell. Now the check that says a part is missing has a **Set up** button.

- **The app installs its packages; Python itself comes from outside.** Which packages are needed changes with the app, and
  they live in its data. Python is a program for the whole PC, like ffmpeg: Hangar installs it (`python?` in
  `hangar.json`). Without it, the button says how to get it.
- **They are not in the release zip.** `numpy` has compiled files that are not signed, and every program in the zip must be
  ([0013](0013-hangar.md)).
- **Only a button starts it**, as it downloads from the internet for something optional.
- **Each part keeps a folder of its own** (`audio-venv`, `music-venv`). It is made beside its place and moved there when its
  packages load, so one that was cut short is never taken for ready, and what worked before stays until then.
- **It is a job like any other**: one at a time, never during a recording, and it can be stopped. Its flight is `THE_PC`, a
  name no folder can have.
- **A paired device may ask for it too.** The packages are fixed and the request says only which part, so it is not one of
  the things kept to the PC in [0009](0009-whole-app-on-the-network.md).
