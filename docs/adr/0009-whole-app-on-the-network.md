# 0009: A paired device gets the whole app

Flight-Studio is used by one person on their own network, and a remote that only showed the live recording was not enough.
So the second server of [0006](0006-remote-door.md) now has the same routes as the main one (`appRoutes`), and its page is
the same app. There is one kind of access: a paired device can do everything, except what belongs to the PC:

- **Letting devices in**, and turning remote access on or off.
- **Choosing folders** (`PC_SETTINGS`).
- **Opening footage from another computer** (`\\server\share`). Windows signs in there just to look, so a device could send
  the PC's sign-in to a computer of its choice. A disk with a letter of its own (`Z:`) still works.
- **Showing a file in File Explorer**, which would open on the PC. A device downloads the file instead.

The rest of 0006 holds: off until turned on, private addresses only, a code for each device, the main server on `127.0.0.1`.

It is still plain HTTP, by choice. Someone on the same network could read the traffic, copy a device's sign-in, and then
use the app: delete flights, or spend on Claude. That is accepted for a home network, and only there. Encryption comes
before any use from outside it. Without HTTPS the browser also keeps the clipboard away, so `copyText` has another way,
and offers no wake lock, so `keepAwake` plays a silent film (`awake.mp4`) to keep the screen on.

The page corrects its counters by the PC's clock (`now` in the state), since two devices are seldom set alike.
