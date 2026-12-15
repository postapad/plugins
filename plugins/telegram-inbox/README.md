# Telegram inbox

Collects the messages you send to your own Telegram bot and puts them into your notes. Permissions: `net` (the bot host), `notes.read`, `notes.create`, `notes.append`, `storage`. Needs plugin API 1.1.

**Desktop only.** The plugin needs network access to an origin you choose, which only the desktop app can grant safely, so it is not available in the web app. It also needs your own self-hosted bot inbox (the Postapad bot host); see the messenger inbox description in the Postapad repository, `docs/INBOX.md`, for how that host works. The manifest has no platform field; the app applies this rule itself.

- **Pair**: in the settings enter the address of your bot host and a device name, press Pair, and send the shown `/pair CODE` to your bot. The device key pair and token stay in the device-only plugin storage.
- **Fetch**: on start, every few minutes (backoff after errors) and on "Fetch now". Messages are opened with the device key (age); the host only holds sealed envelopes.
- **Place**: a message whose target matches exactly one note, or a `/new` for a known group, is placed automatically (setting). Everything else waits in the Inbox view: new note (no group or a chosen group), add to a note, discard. The hint is preselected; ambiguous targets list their candidates; a new group is made only when you choose "Create group" and confirm the app's dialog.
- **Crash safety**: every note write carries the key `inbox:<message id>`, so a crash before the ack never places a message twice.
- Message text is shown as plain text only.

## Layout

```
src/envelope.js     opens sealed envelopes (age-encryption, BSD-3-Clause)
src/hints.js        target resolution and the choices of the Inbox view
src/api.js          the host's HTTP API through net.fetch
src/controller.js   pairing, fetch, claim, place, ack, device storage
src/view.js         DOM (createElement and textContent only)
test/               shared fixtures (test/fixtures) and a fake inbox host
```

The host address is a user-chosen network origin (manifest `netUser` slot `host`): the settings ask the app to allow it, the app shows its own confirmation, and the origin is usable after the app restarts.
