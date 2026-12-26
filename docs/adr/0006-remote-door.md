# 0006: The phone gets a server of its own

**What a device can reach is replaced by [0009](0009-whole-app-on-the-network.md).** Its port is replaced by
[0011](0011-one-port.md). The rest still holds.

The main server stays on `127.0.0.1` and never answers the network. The phone or tablet page is a second server, on the
next port (4481), that is off until it is turned on.

- **It knows only the live recording**: the camera, Mark, and Stop. Flights, films, settings and Claude have no route there,
  so a mistake in a check can't expose them.
- **It answers private addresses only**, by the address Settings shows, and refuses requests from other web pages.
- **A device pairs with a 6-digit code**: one device per code, ten minutes, five tries. Only a digest of its token is kept,
  and each device can be removed in Settings.
- **Sign-in is checked on the route that was matched**, not on the address: `/%61pi/state` is `/api/state` too.

It is plain HTTP. A local certificate would make every phone show a warning, and what could be overheard on the home
network is a camera remote. Don't turn it on on a network you don't trust.
