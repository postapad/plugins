import { A, B, board, cardsOf, lab, setup } from "./helpers.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const notes = () => [
  {
    id: A, title: "Sprint",
    items: [lab("ship it [todo]", "todo"), lab("write docs [doing]", "doing"), lab("old [done]", { name: "done", resolved: true })],
  },
  { id: B, title: "Home", items: [{ kind: "checkbox", text: "buy milk", checked: false }] },
];

describe("loading", () => {
  it("reads the snapshot, groups it and follows the change stream", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    expect(cardsOf(ctl, "c-todo")).toEqual(["ship it"]);
    expect(cardsOf(ctl, "c-done")).toEqual(["old"]);
    host.editNote({ id: A, items: [lab("ship it [todo]", "todo"), lab("new one [todo]", "todo")] });
    await tick();
    expect(cardsOf(ctl, "c-todo")).toEqual(["ship it", "new one"]);
    expect(cardsOf(ctl, "c-doing")).toEqual([]);
    host.removeNote(A);
    await tick();
    expect(cardsOf(ctl, "c-todo")).toEqual([]);
  });

  it("pages through large snapshots", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      id: `01HZZZZZZZZZZZZZZZZZZZZZZ${"ABCDE"[i]}`, title: `N${i}`, items: [lab(`t${i} [todo]`, "todo")],
    }));
    const { ctl } = await setup({ notes: many, pageSize: 2 });
    expect(cardsOf(ctl, "c-todo")).toHaveLength(5);
  });
});

describe("drops", () => {
  it("moves a card by replacing its label through items.apply", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    const card = ctl.columns()[0].cards[0];
    const r = await ctl.move(card.key, "c-doing", 0);
    expect(r).toBe("ok");
    expect(host.note(A).items[0].labels).toEqual([{ name: "doing", resolved: false }]);
    expect(cardsOf(ctl, "c-doing")).toEqual(["ship it", "write docs"]);
    expect(host.calls.filter((c) => c.method === "items.apply")).toHaveLength(1);
    expect(ctl.overrides.size).toBe(0);
  });

  it("resolves in a second step with the fresh fingerprint when dropped on a resolves column", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    const card = ctl.columns()[1].cards[0];
    expect(await ctl.move(card.key, "c-done", 1)).toBe("ok");
    expect(host.note(A).items[1].labels).toEqual([{ name: "done", resolved: true }]);
    expect(host.calls.filter((c) => c.method === "items.apply")).toHaveLength(2);
    expect(cardsOf(ctl, "c-done")).toEqual(["old", "write docs"]);
  });

  it("snaps the card back and says so when the note changed under it", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    const card = ctl.columns()[0].cards[0];
    await ctl.stop(); // no more deltas: the board is now out of date
    host.editNote({ id: A, items: [lab("ship it differently [todo]", "todo")] });
    const r = await ctl.move(card.key, "c-doing", 0);
    expect(["stale", "conflict"]).toContain(r);
    expect(ctl.overrides.size).toBe(0);
    expect(ctl.toast.key).toBe("refreshed");
    expect(cardsOf(ctl, "c-todo")).toEqual(["ship it differently"]);
    expect(cardsOf(ctl, "c-doing")).toEqual([]);
  });

  it("snaps back with a read-only message", async () => {
    const { ctl } = await setup({ notes: notes(), readOnly: true });
    const card = ctl.columns()[0].cards[0];
    expect(await ctl.move(card.key, "c-doing", 0)).toBe("read-only");
    expect(ctl.toast.key).toBe("readOnly");
    expect(cardsOf(ctl, "c-todo")).toEqual(["ship it"]);
  });

  it("refuses a drop on Other", async () => {
    const n = notes();
    n[0].items.push(lab("idea [idea]", "idea"));
    const { ctl } = await setup({ notes: n });
    const card = ctl.columns()[0].cards[0];
    expect(await ctl.move(card.key, "other", 0)).toBe("refused");
    expect(ctl.toast.key).toBe("toOther");
  });

  it("reordering in a column writes layout to plugin storage, not to the note", async () => {
    const n = notes();
    n[0].items.push(lab("second [todo]", "todo"));
    const { host, ctl } = await setup({ notes: n });
    const [first, second] = ctl.columns()[0].cards;
    await ctl.move(second.key, "c-todo", 0);
    expect(cardsOf(ctl, "c-todo")).toEqual(["second", "ship it"]);
    expect(host.calls.some((c) => c.method === "items.apply")).toBe(false);
    expect(host.storageData()["layout:b1"].order["c-todo"]).toEqual([second.key, first.key]);
  });

  it("keeps the dropped position under the new fingerprint", async () => {
    const n = notes();
    n[0].items.push(lab("other doing [doing]", "doing"));
    const { host, ctl } = await setup({ notes: n });
    const card = ctl.columns()[0].cards[0];
    await ctl.move(card.key, "c-doing", 0);
    expect(cardsOf(ctl, "c-doing")).toEqual(["ship it", "write docs", "other doing"]);
    const saved = host.storageData()["layout:b1"].order["c-doing"];
    expect(saved[0]).toBe(host.note(A).items[0].fp);
  });
});

describe("modes", () => {
  it("checkbox mode toggles", async () => {
    const { host, ctl } = await setup({ notes: notes(), boardOver: { mode: "checkbox" } });
    expect(cardsOf(ctl, "open")).toEqual(["buy milk"]);
    await ctl.move(ctl.columns()[0].cards[0].key, "done", 0);
    expect(host.note(B).items[0].checked).toBe(true);
    expect(cardsOf(ctl, "done")).toEqual(["buy milk"]);
  });

  it("note key mode writes a built-in key", async () => {
    const { host, ctl } = await setup({
      notes: [{ id: A, title: "One", color: "red" }, { id: B, title: "Two" }],
      boardOver: { mode: "key", noteKey: "color", columns: [{ id: "r", title: "Red", value: "red" }, { id: "g", title: "Green", value: "green" }] },
    });
    expect(cardsOf(ctl, "none")).toEqual(["Two"]);
    expect(await ctl.move(B, "g", 0)).toBe("ok");
    expect(host.note(B).summary.color).toBe("green");
    expect(cardsOf(ctl, "g")).toEqual(["Two"]);
    expect(await ctl.move(B, "none", 0)).toBe("ok");
    expect(host.note(B).summary.color).toBe(null);
  });

  it("note key mode keeps a custom key in a plugin-side copy", async () => {
    const { host, ctl } = await setup({
      notes: [{ id: A, title: "One" }],
      boardOver: { mode: "key", noteKey: "status", columns: [{ id: "s", title: "Active", value: "active" }] },
    });
    expect(await ctl.move(A, "s", 0)).toBe("ok");
    expect(host.note(A).keys.status).toBe("active");
    expect(host.storageData()["mirror:status"]).toEqual({ [A]: "active" });
    expect(cardsOf(ctl, "s")).toEqual(["One"]);
  });
});

describe("new cards and boards", () => {
  it("appends a line to the inbox note", async () => {
    const { host, ctl } = await setup({ notes: notes(), boardOver: { inbox: B } });
    const col = ctl.columns()[0];
    expect(ctl.canAdd(col)).toBe(true);
    expect(ctl.canAdd(ctl.columns()[2])).toBe(false);
    expect(await ctl.addCard("c-todo", "water plants\nnow")).toBe("ok");
    expect(host.note(B).items.at(-1).text).toBe("- water plants now [todo]");
    await tick();
    expect(cardsOf(ctl, "c-todo").some((x) => x.includes("water plants now"))).toBe(true);
  });

  it("opens a note at the line", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    await ctl.open(ctl.columns()[0].cards[0]);
    expect(host.opened[0]).toMatchObject({ id: A });
    expect(host.opened[0].fp).toBeTruthy();
  });

  it("adds, saves and deletes boards in plugin storage", async () => {
    const { host, ctl } = await setup({ notes: notes() });
    await ctl.newBoard("Second");
    expect(ctl.boards).toHaveLength(2);
    expect(host.storageData().boards.boards).toHaveLength(2);
    await ctl.saveBoard({ ...ctl.board, name: "Renamed", query: "label:todo" });
    expect(ctl.board.name).toBe("Renamed");
    await ctl.deleteBoard(ctl.board.id);
    expect(ctl.boards).toHaveLength(1);
    expect(board().id).toBe("b1");
  });
});
