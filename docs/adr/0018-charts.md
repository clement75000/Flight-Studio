# 0018: The charts of a flight

A flight film shows the charts that were used: the departure airport, the SID, the STAR, the approach, the arrival airport.
Claude finds them after landing, before the first cut, so that the cut has them.

- **What was flown comes from the footage**, not from the plan: a runway changed in flight makes a plan wrong. What can't be
  read stays empty, and the user can write it. Their word is never read over again.
- **Claude is asked in steps, each with the least it needs.** It reads this flight's pictures without the web. It
  searches the web without files or commands, and gets only airports, runways and procedure names. Then it looks at the
  charts and says where the route lies, in points; the app has `chart.mjs` draw it. So nothing read on a website can reach
  a file or run a command.
- **The studio skill downloads and draws** (`charts.mjs`, `chart.mjs`), in its own folders: `assets/charts`,
  `assets/plain`, `assets`. A session in Claude Code finds them there. The app's list is `studio/charts.json`.
- **The app places them**, not Claude: which part of the flight a chart belongs to is known. A clip needs six seconds from
  one camera. One without room is named.
- **On an airport chart the runway is not ringed.** The stand is ringed instead, when it is known and Claude has read its number on the chart. It is never guessed: without it the chart is
  shown plain. `chart.mjs` rings a stand when both ends of its "runway" are the same point. Each stand gets a file of its
  own, so that a cut keeps the picture it was made with. A chart that still has a ring round its runway is shown plain, and
  "Put it in the film" takes the new picture over into a cut that has the old one.
- **Files the user saves in `assets/charts` are taken in by themselves.** Some sites refuse a program, and only the user can
  get the chart. Putting it there is the ask, so nobody has to press a key: with the flight open, Claude looks at the new
  files and says which of the missing charts each one is, by what is printed on it, and the route is drawn. The web is not
  searched for the rest. The app begins on a file by itself only once, whatever comes of it, and holds back as after landing
  ([0010](0010-after-landing.md)); the page keeps a key for it. A file stays where and as it is, under its own name. One that
  is of no use is named on the page with the reason, and is looked at again only when the route is corrected. A file never
  takes the place of a chart that is there: that is what Replace is for. What the app or the skill put in the folder has a
  picture of the same name in `assets/plain`, so it is not taken for the user's, also after it was removed from the list.
- **A chart is never removed to free space**: its site may only have a newer edition by then.
- **A failed search never costs the film.** The cut is made without charts, and the page says why each is missing.

## ChartFox

A ChartFox account can be connected (OAuth with PKCE, the answer on `127.0.0.1:4485`). Its terms don't allow
its charts to be changed or passed on. So they are only shown, from the app's data folder and never from a flight, with its
credit; the film takes the official chart. When ChartFox gives the publisher's own link, that is downloaded instead of
searched for. Nothing of ChartFox's goes to Claude. Disconnecting deletes the sign-in and the copies.

Signing in needs a client ID. The user enters their own once, in Settings; one put in when the app is built
(`CHARTFOX_CLIENT_ID`) is used when they haven't. Their application at ChartFox must have the return address above. The app
never asks for a ChartFox password, as only ChartFox's own page may.

ChartFox's documentation says that every application gets a client secret, and does not mention PKCE. So the user can enter
the secret of their own application beside the ID. It is sent only to ChartFox's token address, with the proof, to sign in
and to renew; without one, nothing is sent in its place. No secret is ever put in when the app is built: everybody who has
the app could read it. Entering a client ID again replaces both.

The client ID, its secret and the sign-in are sealed by Windows' data protection for the user's account (`vault.ts`), and the
secret and the keys are never sent to any page. A copy of the files is of no use elsewhere; a program that already runs as the user could still open
them. When Windows can't seal, nothing is stored: there is no plain-text way round. Disconnecting keeps the client ID and
its secret, and changing or removing them signs out.

A paired device can do all of this too, with nobody at the PC. ChartFox answers to `127.0.0.1` only, which on another device
leads to a page that can't open. The user pastes that page's address, and the PC finishes the sign-in. An answer works once,
for the sign-in that waits, and with a proof (PKCE) that never leaves the PC. The client ID, a secret entered there and the answer cross the network
unencrypted, like the rest of the app there ([0009](0009-whole-app-on-the-network.md)); ChartFox's keys never do.
