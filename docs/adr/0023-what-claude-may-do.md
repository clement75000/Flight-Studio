# 0023: The user chooses what Claude may do in a conversation

What Claude may do was fixed in code. It is now a choice under Settings, for conversations only: a note, a question and a
reply.

|                            | Off                                           | Ask me                                   | On                                              |
| -------------------------- | --------------------------------------------- | ---------------------------------------- | ----------------------------------------------- |
| The web                    | No search, no pages, and no search for charts | Each search and address first            | As in [0022](0022-chat-installs-and-browses.md) |
| The files of the flight    | Pictures of the footage only                  | Each file first                          | Any file of this flight                         |
| Installing what is missing | Claude says what is missing                   | The answer comes with the **Set up** key | As in 0022                                      |

- **The first settings**: the web and installing are on, as they were. The files of the flight are new, and ask first.
- **Nothing here runs a command or writes a file**, and no setting allows it. Changes to the film still wait to be accepted.
- **What runs by itself keeps its fixed minimum** (`may` in `claude.ts`): a setting can't break the first cut, and there is
  nobody to ask after landing. The web is the exception: off is off for the charts too. Links from the user's own ChartFox
  account still work, as the app gets those itself. "Ask me" doesn't stop the search for charts: its button is the yes.

**The gate**

- **An allow rule was not enough.** Claude Code needs no permission to read in the folder it works in, so
  `--allowedTools Read(./studio/sheets/**)` never kept it to the contact sheets. Measured with 2.1.357: it read a file beside
  them. So every tool of a conversation gets an `ask` rule, which wins over any allow rule, and Claude Code asks our server
  each time (`--permission-prompt-tool`). The automatic steps still have that old rule, and can read their flight's folder.
- **`gate.ts` is that server**: MCP with one tool, on `127.0.0.1` with a port and a key of its own, open for one request. It
  is not among the app's routes, whose checks are made for pages.
- **It fails closed.** Without the gate, or with a tool it doesn't know, the answer is no.
- **A file is judged by where it really is**, after links and `..`, and only this flight's folder counts, whatever is
  allowed. A path to another computer is refused before it is looked at: Windows would sign in there.
- **The whole address, search or file name is shown.** One too long to read is refused.
- **A question waits five minutes**, then counts as no, and Claude goes on without it. One job runs at a time and no
  recording starts meanwhile, so it can't wait for ever. Stop ends it at once.
- **Questions and answers are lines of the conversation**, and a paired device may answer them.

**Each kind of work may have its own model and effort**, or takes the ones for everything. A reply counts as a reply, whatever
started the conversation.
