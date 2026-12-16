import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakePlugin } from "@postapad/plugin-api/testing";
import { EN, KO } from "../src/i18n.js";
import { REPLIES_EN, REPLIES_KO } from "../src/replies.js";
import { readSetup } from "../src/session.js";
import { corpus, manifest } from "./helpers.js";

const here = dirname(fileURLToPath(import.meta.url));

async function client(deviceStorage) {
  return (await startFakePlugin({ manifest: manifest(), notes: corpus.notes, deviceStorage, rateLimits: false })).client;
}

describe("mode", () => {
  it("starts with no mode on a new install and keeps a paired host device on Bot host", async () => {
    expect((await readSetup(await client({}))).mode).toBeNull();
    expect((await readSetup(await client({ account: { status: "paired" } }))).mode).toBe("host");
    expect((await readSetup(await client({ prefs: { mode: "direct" } }))).mode).toBe("direct");
    expect((await readSetup(await client({ account: { status: "paired" }, prefs: { mode: "direct" } }))).mode).toBe("direct");
  });

  it("changes its signature when the setup changes", async () => {
    const a = await readSetup(await client({ prefs: { mode: "direct" } }));
    const b = await readSetup(await client({ prefs: { mode: "direct" }, "direct.owner": { userId: 7 } }));
    expect(a.sig).not.toBe(b.sig);
  });
});

describe("manifest", () => {
  it("asks for api 1.2, the Telegram origin next to the host slot, a settings page and a toolbar button", () => {
    const m = JSON.parse(readFileSync(join(here, "..", "manifest.json"), "utf8"));
    expect(m.api).toBe("1.2");
    expect(m.net).toEqual(["https://api.telegram.org"]);
    expect(m.netUser.map((s) => s.id)).toEqual(["host"]);
    expect(m.contributes.settings.title).toEqual({ en: "Telegram inbox", ko: "텔레그램 받은 편지함" });
    expect(m.contributes.views[0].toolbar).toBe(true);
  });
});

describe("strings", () => {
  it("has every UI string and every bot reply in English and Korean", () => {
    expect(Object.keys(KO).sort()).toEqual(Object.keys(EN).sort());
    expect(Object.keys(REPLIES_KO).sort()).toEqual(Object.keys(REPLIES_EN).sort());
  });
});
