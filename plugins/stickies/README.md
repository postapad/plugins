# stickies

Mobile sticky-note wall: pinned notes (or one group or topic) as a grid of stickies in their own colour and shape, with the title and the first lines as text.

- Tap a sticky to open the note in Postapad. Long press (or the context menu key) opens a sheet: pin or unpin, colour, move earlier or later.
- Order is kept per plugin in plugin storage. Everything is drawn by the plugin with `createElement`; note text is rendered by a small Markdown-to-nodes converter, never as HTML.
- Permissions: `notes.read`, `notes.read.text` (previews), `items.write` (pin and colour), `storage`.

## Layout of the source

| File | Role |
| --- | --- |
| `src/main.js` | `activate(client)`: mounts the view into the document |
| `src/controller.js` | State, snapshot and change stream, previews, actions |
| `src/model.js` | Filters, ordering, colours (pure) |
| `src/markdown.js` | Markdown lines to nodes (pure) |
| `src/view.js` | State to nodes (pure) |
| `src/vnode.js` | `h()` and `mount()` |
| `src/press.js` | Tap and long-press recognizer |
| `src/styles.js`, `src/i18n.js` | Style rules (adopted style sheet) and en/ko strings |
| `test/` | Vitest tests using the fake host (`@postapad/plugin-api/testing`) |
| `e2e/stickies-phone.spec.ts` | Phone-viewport Playwright spec for the Postapad repository (see `e2e/README.md`) |

## Tests

The tests need `@postapad/plugin-api`, which lives in the Postapad repository, so they run there: copy or link `test/` into a Postapad workspace whose vitest resolves `@postapad/plugin-api/testing` and the plugin sources (see `test/README.md`).
