# Security policy

## Reporting a vulnerability

Report it privately: on this repository's **Security** tab, choose **Report a vulnerability**. Say what you found, how to
reproduce it and what an attacker could do with it. Never open a public issue for it, and never put a password, key or
token in a report.

Fixes go into the newest version only.

## Scope

In scope: another web page or program reaching the app through its local address, a device that isn't paired getting in, a
file read or written outside the flight folders, and text from Claude or from a flight's files that runs commands or
changes something without the user's yes.

Known limits: a conversation with Claude can read web pages, and a misleading page could make Claude put something about
the flight in an address, or start the install of a part the app lists as missing. It can't choose what is run
(`docs/adr/0022-chat-installs-and-browses.md`). When you also let it read the files of the flight, that holds for what
they say too. **Ask me**, under Settings, shows you each address and file first (`docs/adr/0023-what-claude-may-do.md`).
The steps that run by themselves can read their own flight's folder.

Paired devices use plain HTTP, so use them only on a network you trust (`docs/adr/0009-whole-app-on-the-network.md`).

The ChartFox client ID, client secret and sign-in are encrypted for your Windows account. That protects them from other accounts and in
copied files, not from a program that already runs as you. Signing in from a paired
device sends the client ID, its secret if you enter one there, and ChartFox's one-time answer over plain HTTP, never the
keys. Enter a client secret on the PC itself when you can.

Out of scope: Claude Code itself (report it to Anthropic), and the media skills
([report it there](https://github.com/clement75000/Claude-Skills/security/advisories/new)).
