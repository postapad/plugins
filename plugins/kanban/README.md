# Kanban

A board view over your labels, checkboxes or a note property. Permissions: `notes.read`, `items.write`, `storage`.

- **Labels**: cards are lines with one of the chosen labels, one column per label plus "Other". A column marked "Resolves the label" strikes the label through instead of removing it.
- **Checkbox**: cards are checkbox lines, columns Open and Done.
- **Notes**: cards are notes, columns are the values of a note property (`color`, `shape`, `pinned`, `archived`, `topics`, `start`, `due`, or a name of your own; custom names are remembered by the plugin because the host does not report them).
- Drag a card (long press on a phone), use the card menu "Move to…", or `Ctrl+Shift+←/→` to change column and `Ctrl+Shift+↑/↓` to reorder. Arrows move focus, Enter opens the note.
- If a note changed since the board last saw it, the card snaps back and the board refreshes.
- Order and collapsed columns are stored in the plugin's own data, never in notes.

## Layout

```
src/model.js        pure grouping, query filter and drop planning
src/controller.js   snapshot, change stream, guarded writes, storage
src/view.js         DOM, drag, keyboard, move menu, settings
src/styles.js       constructable style sheet (no style element, no inline style attribute)
test/               unit tests against the plugin-api fake host
```

## Tests

From the repository root: `npm test -- plugins/kanban` (all plugins: `npm test`). The tests use the plugin API's fake host from a Postapad checkout, see the root README (`POSTAPAD_CHECKOUT`).
