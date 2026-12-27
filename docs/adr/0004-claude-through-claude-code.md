# 0004: Claude runs through Claude Code

Changed by [0023](0023-what-claude-may-do.md): in a conversation the user chooses what Claude may do.

No API key: the user's own Claude Code and account. The user's settings, hooks and servers are left out of these
requests. The first cut, notes and the critic may only read the flight's files, to look at its
contact sheets: a critic that never sees the film can only judge its words. Only the publish step runs commands, from a
fixed list; the shot plan and the house style get no tools at all. Answers follow a JSON schema; a first cut must also pass the edit engine's own `--plan`, with up to
two corrections.

The publish step's list includes `node`, `python` and `ffmpeg`, which the studio skill's scripts need. That is as much
trust as running the skill by hand; it is not a sandbox. Replies in a conversation never get it (ADR 0007).
