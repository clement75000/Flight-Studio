# 0011: One port, on this PC and on the network

The page for paired devices was on the next port (4481), so the app had two addresses to remember and to allow. Now both
use the same one: `127.0.0.1:4480` on the PC, and `<the PC's address>:4480` from another device.

They are still two servers. The main one stays on `127.0.0.1`. The one for devices listens on each private address of the
PC by itself, never on `0.0.0.0`: that would clash with the main server, and the operating system would no longer keep the
two apart. What may be asked, and by whom, is still decided by [0006](0006-remote-door.md) and
[0009](0009-whole-app-on-the-network.md).

An address can change while remote access is on (Wi-Fi comes back, the router gives another one), so the list is looked at
every five seconds: new addresses get a door, and old ones lose theirs.

With the stand-ins the pretend network is `127.0.0.2`, so tests cover both on one port without opening the PC to anyone.
