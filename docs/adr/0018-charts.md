# 0018: The charts of a flight

A flight film shows the charts that were used: the departure airport, the SID, the STAR, the approach, the arrival airport.
Claude finds them after landing, before the first cut, so that the cut has them.

- **What was flown comes from the footage**, not from the plan: a runway changed in flight makes a plan wrong. What can't be
  read stays empty, and the user can write it. Their word is never read over again.
- **Claude is asked in three steps, each with the least it needs.** It reads this flight's pictures without the web. It
  searches the web without files or commands, and gets only airports, runways and procedure names. Then it looks at the
  charts and says where the route lies, in points; the app has `chart.mjs` draw it. So nothing read on a website can reach
  a file or run a command.
- **The studio skill downloads and draws** (`charts.mjs`, `chart.mjs`), in its own folders: `assets/charts`,
  `assets/plain`, `assets`. A session in Claude Code finds them there. The app's list is `studio/charts.json`.
- **The app places them**, not Claude: which part of the flight a chart belongs to is known. A clip needs six seconds from
  one camera. One without room is named.
- **A chart is never removed to free space**: its site may only have a newer edition by then.
- **A failed search never costs the film.** The cut is made without charts, and the page says why each is missing.

## ChartFox

A ChartFox account can be connected (OAuth with PKCE, no secret, the answer on `127.0.0.1:4485`). Its terms don't allow
its charts to be changed or passed on. So they are only shown, from the app's data folder and never from a flight, with its
credit; the film takes the official chart. When ChartFox gives the publisher's own link, that is downloaded instead of
searched for. Nothing of ChartFox's goes to Claude. Disconnecting deletes the sign-in and the copies.

The app's client ID is put in when it is built (`CHARTFOX_CLIENT_ID`). Without it, only the sign-in is missing.
