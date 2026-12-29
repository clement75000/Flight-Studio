# 0007: Conversations are kept with the flight, and a reply gets words, not tools

Changed by [0022](0022-chat-installs-and-browses.md): a reply may also read the web, and name a missing part to install.
Changed by [0023](0023-what-claude-may-do.md): the user chooses that, and may let it read the files of the flight.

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
- **Chat never edits the cut.** In every conversation about the film (first cut, note, critic, question) a reply may hold a
  proposal, checked by the same schema and accepted change by change in the cutting room, where it can be watched before
  it is taken. The conversations of the shot plan and the publish kit hold words only.
- **The same goes for the highlight and the Shorts.** One proposal may hold changes to all three. They are looked at, and
  taken or left, in the same list; those to the highlight and the Shorts are made by the server, as those to sounds are.
  A message says when it is written on the Shorts page, so that "it" means what is on the screen.
- **Replies wait in the job queue** like other work: one at a time, and none while recording.
- **What Claude writes is not trusted**: it may repeat words from files. Its Markdown becomes plain data, then React
  elements. There is no HTML and no remote picture, and a link goes only to the web and shows where it leads. A flight
  folder can come from elsewhere, so what its files say never picks a tool or becomes an option of a command.
- **The phone has no route to any of it** (ADR 0006).

**Claude is in one place**: a panel with what waits for the user, the conversation, and the earlier ones. There were four
(windows, a dock, an assistant and a tab), and the same proposal showed twice. Hiding the panel never stops the work. It
takes room beside or under the page instead of covering it, but for a phone, where it is a sheet. It stays closed on Record
and while recording. On the log and the publish page it opens by itself only for something that waits, so the picture
keeps its room.
