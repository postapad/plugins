# Phone e2e spec

`stickies-phone.spec.ts` is written for `apps/web/e2e/` of the Postapad repository (it imports `./fixtures`, which fails a test on any CSP violation or console error).

Copy it with `cp plugins/stickies/e2e/stickies-phone.spec.ts <postapad>/apps/web/e2e/`. It runs under the existing Chromium and WebKit projects; the spec itself sets a phone viewport (390x844 and 320x640, touch, mobile user agent flags) so both engines test the phone layout. Run: `npm run test:e2e -w apps/web -- stickies-phone`.

Before it can pass, the app build must include the plugin (the `plugins.lock` entry built from this repository) and the plugin must be enabled with its permissions granted. The spec's `openStickies` helper does that through the Views menu; the selectors in the `UI` object at the top (menu and permission dialog test ids) are the only app-specific part to adjust at integration. The plugin's own markup is stable: `sticky`, `sheet`, `act-*`, `color-*`, `filter`, `wall-empty` test ids inside the plugin frame.
