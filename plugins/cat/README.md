# cat

A small cat that lives in the strip under the note list (`sidebar.bottom` slot).

- Permissions: `storage` (its needs and look) and `editor.activity` (typing on/off, to know the user is busy; never text). It has no access to notes.
- The strip frame owns the cat. Commands run in the plugin's hidden frame, which cannot reach the strip, so they leave a request in storage (`inbox`) that the strip picks up within a second.
- `src/state.ts` and `src/pet.ts` are pure (no DOM) and have unit tests in `test/` (`npm test -- plugins/cat` from the repository root, see the root README).
- `src/cat-base-css.js` is the cat's style sheet as a string; it is applied with a constructable style sheet because plugin frames take no `<style>` elements.
