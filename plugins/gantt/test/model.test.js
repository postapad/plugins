import { describe, expect, it } from "vitest";
import { applyPatch, axisCells, axisRange, barGeometry, buildRows, groupRows, keyAction, movePatch, spanOf } from "../src/model.js";

const TODAY = "2026-03-10";
const N1 = "01HZZZZZZZZZZZZZZZZZZZZZZA";
const N2 = "01HZZZZZZZZZZZZZZZZZZZZZZB";
const note = (id, extra = {}) => ({ id, title: id.slice(-1), group: "", topics: [], labels: [], start: null, due: null, color: null, shape: null, pinned: false, archived: false, rev: "1", ...extra });
const item = (noteId, line, extra = {}) => ({ fp: `fp${noteId.slice(-1)}${line}`, noteId, line, kind: "dated", text: `line ${line}`, labels: [], start: null, due: null, ...extra });

function sample() {
  return {
    notes: new Map([
      [N1, note(N1, { start: "2026-03-02", due: "2026-03-06", topics: ["work"] })],
      [N2, note(N2, { archived: true, due: "2026-03-01" })],
    ]),
    items: new Map([
      [N1, [
        item(N1, 3, { due: "2026-03-08", checked: true }),
        item(N1, 5, { start: "2026-03-04", labels: [{ name: "wip", resolved: false }] }),
        item(N1, 6),
      ]],
    ]),
  };
}

describe("rows and shapes", () => {
  it("makes rows only for dated, non-archived notes and dated items", () => {
    const rows = buildRows(sample(), TODAY);
    expect(rows.map((r) => [r.kind, r.shape])).toEqual([["note", "bar"], ["item", "milestone"], ["item", "open"]]);
  });

  it("spans: due only is one day, start only runs on to today", () => {
    expect(spanOf({ start: null, due: "2026-03-08" }, TODAY)).toEqual({ from: "2026-03-08", to: "2026-03-08" });
    expect(spanOf({ start: "2026-03-04", due: null }, TODAY)).toEqual({ from: "2026-03-04", to: TODAY });
    expect(spanOf({ start: "2026-03-20", due: null }, TODAY)).toEqual({ from: "2026-03-20", to: "2026-03-20" });
    expect(spanOf({ start: "2026-03-09", due: "2026-03-05" }, TODAY)).toEqual({ from: "2026-03-05", to: "2026-03-09" });
  });

  it("groups by note, label or topic and hides done items", () => {
    const rows = buildRows(sample(), TODAY);
    expect(groupRows(rows).map((g) => g.rows.length)).toEqual([3]);
    expect(groupRows(rows, { hideDone: true })[0].rows.length).toBe(2);
    const byLabel = groupRows(rows, { groupBy: "label" }, "None");
    expect(byLabel.map((g) => g.title)).toEqual(["wip", "None"]);
    const byTopic = groupRows(rows, { groupBy: "topic" }, "None");
    // Item rows inherit the note's topics, so every row here is in "work".
    expect(byTopic.map((g) => g.title)).toEqual(["work"]);
  });
});

describe("date patches", () => {
  const bar = () => buildRows(sample(), TODAY)[0];
  const diamond = () => buildRows(sample(), TODAY)[1];
  const open = () => buildRows(sample(), TODAY)[2];

  it("moving a bar shifts both dates", () => {
    expect(movePatch(bar(), "move", 2, "day", TODAY)).toEqual({ start: "2026-03-04", due: "2026-03-08" });
    expect(movePatch(bar(), "move", 0, "day", TODAY)).toBe(null);
  });

  it("moving a diamond or an open bar changes the one date it has", () => {
    expect(movePatch(diamond(), "move", -1, "day", TODAY)).toEqual({ due: "2026-03-07" });
    expect(movePatch(open(), "move", 1, "day", TODAY)).toEqual({ start: "2026-03-05" });
  });

  it("resizing changes one end and never crosses the other", () => {
    expect(movePatch(bar(), "end", 3, "day", TODAY)).toEqual({ due: "2026-03-09" });
    expect(movePatch(bar(), "end", -10, "day", TODAY)).toEqual({ due: "2026-03-02" });
    expect(movePatch(bar(), "start", -2, "day", TODAY)).toEqual({ start: "2026-02-28" });
    expect(movePatch(bar(), "start", 10, "day", TODAY)).toEqual({ start: "2026-03-06" });
    expect(movePatch(diamond(), "end", 1, "day", TODAY)).toBe(null);
  });

  it("resizing the end of an open bar sets a due date from today", () => {
    expect(movePatch(open(), "end", 2, "day", TODAY)).toEqual({ due: "2026-03-12" });
    expect(movePatch(open(), "end", -20, "day", TODAY)).toEqual({ due: "2026-03-04" });
  });

  it("keeps the time and offset of date-time values", () => {
    const row = { shape: "bar", start: "2026-03-02T09:00:00+09:00", due: "2026-03-06T18:00:00+09:00" };
    expect(movePatch(row, "move", 1, "day", TODAY)).toEqual({ start: "2026-03-03T09:00:00+09:00", due: "2026-03-07T18:00:00+09:00" });
  });

  it("steps a unit of the zoom level from the keyboard", () => {
    expect(movePatch(bar(), "move", 1, "week", TODAY)).toEqual({ start: "2026-03-09", due: "2026-03-13" });
    expect(movePatch(bar(), "end", 1, "month", TODAY)).toEqual({ due: "2026-04-06" });
  });

  it("applyPatch recomputes the shape and span", () => {
    const next = applyPatch(open(), { due: "2026-03-12" }, TODAY);
    expect(next.shape).toBe("bar");
    expect(next.to).toBe("2026-03-12");
  });
});

describe("keys", () => {
  const key = (key, mods = {}) => keyAction({ key, ...mods });
  it("Alt+arrows shift, Shift+Alt+arrows resize the end", () => {
    expect(key("ArrowRight", { altKey: true })).toEqual({ type: "shift", n: 1 });
    expect(key("ArrowLeft", { altKey: true })).toEqual({ type: "shift", n: -1 });
    expect(key("ArrowRight", { altKey: true, shiftKey: true })).toEqual({ type: "resize", n: 1 });
  });
  it("moves between rows, opens and leaves shortcuts alone", () => {
    expect(key("ArrowDown")).toEqual({ type: "focus", to: "next" });
    expect(key("Home")).toEqual({ type: "focus", to: "first" });
    expect(key("Enter")).toEqual({ type: "open" });
    expect(key("ArrowRight", { ctrlKey: true })).toBe(null);
    expect(key("x", { altKey: true })).toBe(null);
  });
});

describe("axis", () => {
  it("covers every row and today, with a minimum width", () => {
    const rows = buildRows(sample(), TODAY);
    const range = axisRange(rows, TODAY, "day");
    expect(range.from <= "2026-03-02" && range.to >= TODAY).toBe(true);
    expect(range.days).toBeGreaterThanOrEqual(30);
  });

  it("builds month bands and zoom ticks that tile the range", () => {
    const range = { from: "2026-02-20", to: "2026-03-10", days: 19 };
    const { top, bottom } = axisCells(range, "day");
    expect(top.map((c) => c.span)).toEqual([9, 10]);
    expect(bottom).toHaveLength(19);
    const week = axisCells(range, "week").bottom;
    expect(week.reduce((a, c) => a + c.span, 0)).toBe(19);
    expect(week.slice(1).every((c) => c.day >= "2026-02-23")).toBe(true);
  });

  it("places bars by day offset with a minimum width", () => {
    const range = { from: "2026-03-01", to: "2026-03-31", days: 31 };
    expect(barGeometry({ from: "2026-03-03", to: "2026-03-05" }, range, 10)).toEqual({ left: 20, width: 30 });
    expect(barGeometry({ from: "2026-03-03", to: "2026-03-03" }, range, 2).width).toBe(6);
  });
});
