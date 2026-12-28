# 0008: What may be deleted

A flight's folder holds recordings that can't be made twice, some of them hard links to the user's own files. So the app
deletes in three ways only, each asked for by the user.

**Free up space** removes files the app can make again, from an explicit list of names (`madeAgain` in `core/storage.ts`):
the editing copies, previews and contact sheets of takes it prepared itself, the sheets of the film that the critic looks
at (`studio/sheets/_film-N.jpg`; no take's name starts with `_`), the working files of the last render, and
leftovers of work that was cut short.

- **A name that is not on the list stays**, whatever it is. Nothing in `video/` or `studio/source/` is on it, except a copy
  from another disk that was cut short and whose original is still there. Clips brought in with a cut are not takes, so
  they stay too.
- **It is refused when a recording is missing**, as the files could not be made again.
- **What is removed is what was shown**: the list has a stamp, and another list removes nothing.
- `studio/freed.json` is written first. It keeps those takes from being prepared again until the user asks, also after a
  restart or a crash.

**Delete this flight** moves the whole folder to the Windows Recycle Bin.

- **It says whether another copy is known.** Only a file of the same size where the flight was opened from counts. A hard
  link alone does not: the other name may itself be in the bin. For the only copy, the user types a word.
- **Windows deletes for good, without a word, what its bin can't take.** So the bin's settings for that disk are read
  first, and the user is told and types a word before anything is deleted for good. Windows is also asked to warn, in case
  the settings were read wrongly.
- The folder's path goes to PowerShell in the environment, never inside a command.

**Remove**, beside music or a sound that the user added, moves that one file to the Recycle Bin.

- **Only files in `music/own/` and `music/effects/`**, by the names the app lists there.
- **It is never deleted for good.** When the bin can't take it, it stays, and the user is told to delete it in the folder.
- What was said of the file goes with it: the film has no music if that was it, and an effect that played it is an idea again.

All are refused while a recording runs or the flight has work waiting or running, and hold new work off meanwhile. They
don't follow links: a file behind one is never touched, and a flight that holds one can't be deleted from the app. A paired
device can do all three, and is asked the same (ADR 0009).

Sizes and needs are shown before work starts. The needs are estimates, so they only warn; work is refused when even half
the estimate would not fit.
