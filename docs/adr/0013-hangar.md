# 0013: Installed by Hangar

[Hangar](https://github.com/clement75000/Hangar) installs, starts, updates and pairs the app, so the app keeps no installer
or updater of its own. `hangar.json` says how, and a zip of its own (`flight-studio-<version>-hangar.zip`) carries it at the
root. The other zip stays, for a computer without Hangar.

- **Folders and settings stay the app's.** Hangar gives no folder: two places to choose one would disagree. The data stays in
  `%LOCALAPPDATA%\Flight-Studio`, so an update or an uninstall never touches it.
- **`/api/hangar` is the pairing contract**, the same for every app Hangar knows. It only words what `Remote` already does,
  and it is under `onPc`: a paired device can't let another in.
- **Stopping from Hangar ends the server at once.** The recorder is a process of its own ([0003](0003-recorder-process.md))
  and goes on; work cut short is taken up at the next start, as after a crash.
