# 0007: Conversations are kept with the flight, and a reply gets words, not tools

Each request to Claude is a conversation the user can read and answer: `studio/chats/<id>.jsonl` in the flight's folder.
One line is written for each thing that happens: what was asked, the whole request, Claude's words and steps, the Claude
Code session with its running totals, and how it ended.

- **The file is the conversation.** It survives a restart and goes with the folder. Pages get each new line, and the answer
  as it is written, over the one event stream; a page that missed something reads the file again.
- **A reply continues Claude Code's own session** (`--resume`), from the folder it was started in, because Claude Code finds
  sessions by folder. For a shot plan that is the folder used before the flight. Claude Code may have deleted the session,
  or the folder may have moved. The page then says so and offers a new session that starts from what was said.
- **A reply can do less than the button that started the conversation.** Claude gets no tools, or may only read the flight's
  files to look at its contact sheets. That holds for the publish kit too: only its button may run commands.
- **Chat never edits the cut.** In the first cut's and a note's conversation a reply may hold a proposal, checked by the same
  schema and accepted clip by clip in the cutting room.
- **Replies wait in the job queue** like other work: one at a time, and none while recording.
- **What Claude writes is not trusted**: it may repeat words from files. Its Markdown becomes plain data, then React
  elements. There is no HTML and no remote picture, and a link goes only to the web and shows where it leads. A flight
  folder can come from elsewhere, so what its files say never picks a tool or becomes an option of a command.
- **The phone has no route to any of it** (ADR 0006).

Closing or hiding a window never stops the work. The windows are docked at the right edge, where they take room beside the
page instead of covering it, and hide behind one key. On a phone they are a sheet.
