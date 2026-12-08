# Running these tests

From the plugins repository root: `npm test -- plugins/stickies` (see the root README; needs a Postapad checkout via `POSTAPAD_CHECKOUT`).

The tests need no DOM: the view is a plain node tree. Fake-host details differ from the app (items are records, fingerprints change on every op), so the final check is the phone e2e spec.
