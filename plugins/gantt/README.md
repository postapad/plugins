# gantt

A timeline of notes and items that have a start and/or due date.

- Rows: notes (frontmatter `start` / `due`) and item lines with date marks, grouped by note, label or topic.
- Bars: start and due draw a bar, due alone a diamond, start alone a bar that runs on to today with a faded end.
- Zoom: day, week, month. A line marks today. "Hide done" hides checked items.
- Mouse and touch: drag a bar to move both dates, drag an end to change one. Each drop is one `setDates` write.
- Keyboard: Up/Down/Home/End pick a bar, Left/Right scroll, `Alt+Left/Right` moves it by one unit of the zoom level, `Shift+Alt+Left/Right` changes its end, Enter opens the note.
- Permissions: `notes.read`, `items.write`, `storage` (zoom, grouping and "Hide done" are remembered).
- No dependencies between items.

## Tests

The tests use the plugin API's in-memory fake host. They run with Vitest from a Postapad checkout:

```
POSTAPAD_CHECKOUT=/path/to/postapad npx --prefix "$POSTAPAD_CHECKOUT" vitest run --root plugins/gantt --config vitest.config.mjs
```
