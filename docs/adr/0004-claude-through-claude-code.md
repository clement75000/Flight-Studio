# 0004: Claude runs through Claude Code

No API key: the user's own Claude Code and account. The user's settings, hooks and servers are left out of these
requests. Notes and the critic get no tools, the first cut may only read files, and only the publish step runs commands,
from a fixed list. Answers follow a JSON schema; a first cut must also pass the edit engine's own `--plan`, with up to
two corrections.

The publish step's list includes `node`, `python` and `ffmpeg`, which the studio skill's scripts need. That is as much
trust as running the skill by hand; it is not a sandbox. Replies in a conversation never get it (ADR 0007).
