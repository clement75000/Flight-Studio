# 0022: The chat can look things up and install what is missing

Both can be turned off, or made to ask first, since [0023](0023-what-claude-may-do.md).

Replies to Claude had words and the contact sheets only ([0007](0007-conversations.md)), and Python came from outside
([0021](0021-setting-up-python-parts.md)). Asked to install a missing tool, or about an airport's wind limits, Claude could
only say that it couldn't. Both are changed here; the rest of those decisions holds.

**Installing**

- **Claude names a part, the app installs it.** An answer may hold `setUp`: names from `SETUPS` that are missing now. Claude
  gets no command line. What is run is fixed in `media/install.ts`, and nothing Claude or a page wrote ends up in it.
- **The parts** are ffmpeg (winget), the media skills (a plugin of Claude Code), the sound recorder, and music with the
  voice. The last two install Python for the user's account with winget when the PC has none.
- **The pilot's message is the yes.** Claude is told to name a part only when the pilot asks. If a page or a flight's file
  misled it, the worst that happens is that a part the app already lists as missing is installed.
- **It is the same job as the Set up button**: in the queue, never during a recording, with a Stop key. The conversation
  shows how it goes. It counts as done only when the app finds the part.
- **winget's and the packages' licence questions are accepted** without being shown, as nobody can answer them there.
- **A conversation works without ffmpeg and the skills**, or it could not be asked to install them.
- Shot Director, a graphics driver and Claude Code itself stay the user's to install.

**Browsing**

- **A reply and a note may search the web and read pages.** Not sign in, post or upload. The steps in the conversation show
  each search and each address.
- **The web and the flight are now in one request.** Finding charts keeps them apart; a conversation can't, as its question
  is about the flight. A page that misleads Claude could make it put something about the flight in an address. Claude is told not to,
  and gets no commands, but that is not a wall. A flight's folder holds no passwords or keys.
- **What a page says changes nothing by itself**: changes to the film still wait to be accepted.
