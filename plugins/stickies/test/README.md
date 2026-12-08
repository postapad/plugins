# Running these tests

`@postapad/plugin-api` lives in the Postapad repository (`packages/plugin-api`), so the tests run there. From a Postapad checkout:

1. Make `plugins/stickies` of the plugins repository reachable, for example check the plugins repository out next to it and add a vitest project (or a one-off config) whose `include` is `<plugins>/plugins/stickies/test/**/*.test.ts` and whose `resolve.alias` maps `@postapad/plugin-api/testing` to `packages/plugin-api/src/testing.ts`.
2. `npx vitest run --root <plugins>/plugins/stickies`

The tests need no DOM: the view is a plain node tree. Fake-host details differ from the app (items are records, fingerprints change on every op), so the final check is the phone e2e spec.
