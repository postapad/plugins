# Telegram inbox

Collects the messages you send to your own Telegram bot and puts them into your notes. Permissions: `net` (`https://api.telegram.org` for Direct mode, and the bot host you choose for Bot host mode), `notes.read`, `notes.create`, `notes.append`, `storage`. Needs plugin API 1.2.

**Desktop only.** The plugin needs network access that only the desktop app can grant safely, so it is not available in the web app. The manifest has no platform field; the app applies this rule itself.

## Two ways to connect

Choose one in the plugin's settings (Settings > Plugins > Telegram inbox). One mode per device.

- **Bot host**: your own server (the Postapad bot host, see `docs/INBOX.md` in the Postapad repository) reads your bot, keeps sealed messages for 30 days and serves several devices. In the settings enter the host's address and a device name, press Pair, and send the shown `/pair CODE` to your bot. A device that was paired before this version stays on Bot host.
- **Direct**: this computer reads your bot itself, with no server. Paste the bot token from @BotFather, then send the shown `/pair XXXX-XXXX` to your bot to link your Telegram account (one account per bot). The token is checked, then kept only in this device's plugin storage; it is never shown again, and the settings offer Replace and Remove. If you lose the computer, revoke the token in @BotFather (`/revoke`).

Direct mode limits, which the settings say in plain words:

- **One device per bot.** Telegram hands a bot's messages to one reader at a time. If another program (another device in Direct mode, or a bot host) reads the same bot, or the bot has a webhook, the settings show it and stop; they never fight for the bot. "Remove webhook" asks first and names the bot.
- **Messages arrive while Postapad runs** on this computer, also when the Inbox view is closed: the plugin asks the app for a hidden background frame that reads Telegram in Direct mode. Nothing is read while the app is closed or the plugin is off. Telegram keeps messages that were not picked up for about 24 hours (unverified, not checked against a live bot yet) and then deletes them. To keep them longer, use a bot host.
- Messages sent before the account is linked are not kept.
- The local inbox holds up to 100 waiting messages (128 KiB); when it is full the plugin stops reading until you place or discard some, and the messages stay at Telegram.

Both modes use the same commands (`/add`, `/new`, replies to the bot) and the same note-matching rules.

## How it works

- **Place**: a message whose target matches exactly one note, or a `/new` for a known group, is placed automatically (setting). Everything else waits in the Inbox view: new note (no group or a chosen group), add to a note, discard. The hint is preselected; ambiguous targets list their candidates; a new group is made only when you choose "Create group" and confirm the app's dialog.
- **Crash safety**: every note write carries a key (`inbox:<message id>`; in Direct mode `inbox:tg:<bot>:<chat>:<message>`), so a crash before the offset or ack never places a message twice. In Direct mode the Telegram offset moves forward only after the note or waiting entry is written.
- **Replies**: in Direct mode the bot answers in the sender's language (Korean or the app language) with the same short texts as a bot host.
- **Processed history**: messages you placed or discarded stay below the waiting ones, marked "Processed" (or "Discarded"), with sender, times and where they went; the note title opens the note. Delete one entry or "Clear processed" (asks first). History is kept in its own storage keys and deleting it never touches notes or the record that stops a replayed message from being placed again. It keeps the newest 100 entries (at most about 40 KiB) and says so in the section; messages handled before this version have none.
- Message text is shown as plain text only.
- The Inbox view has a refresh button at the top right (fetches now, in both modes) and a top-bar button (API 1.2). When nothing is set up yet it offers a button that opens the plugin settings.

## Layout

```
src/envelope.js     opens sealed envelopes (age-encryption, BSD-3-Clause)
src/hints.js        target resolution and the choices of the Inbox view
src/api.js          the host's HTTP API through net.fetch
src/controller.js   Bot host mode: pairing, fetch, claim, place, ack, device storage
src/grammar.js      the command grammar (shared corpus: test/fixtures/commands.json)
src/telegram.js     the Telegram Bot API through net.fetch, token shape check
src/direct.js       Direct mode: owner, polling, lease, updates, replies, local inbox
src/replies.js      the bot's reply texts (en, ko)
src/session.js      which mode the Inbox view or the hidden background frame runs, and the "Fetch now" frame
src/view.js         the Inbox view (createElement and textContent only)
src/settings.js     the settings page (API 1.2): mode choice, host pairing, direct setup
test/               shared fixtures (test/fixtures), a fake inbox host and a fake Telegram
```

The host address is a user-chosen network origin (manifest `netUser` slot `host`): the settings ask the app to allow it, the app shows its own confirmation, and the origin is usable after the app restarts.
