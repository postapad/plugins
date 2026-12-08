// Stickies state and behaviour. `env.render(node)` shows a tree; `env.setTimer`/`clearTimer` drive long presses and toasts.
import { makeT } from "./i18n.js";
import { createPress } from "./press.js";
import { filterKey, moveInOrder, normalizePrefs, parseFilterKey, wallNotes } from "./model.js";
import { view } from "./view.js";

const PREFS_KEY = "prefs";
const PREVIEW_CONCURRENCY = 3;

export function createController(client, hello, env) {
  const t = makeT(hello.locale);
  const can = (p) => hello.permissions.includes(p);
  const s = {
    notes: new Map(),
    texts: new Map(),
    prefs: normalizePrefs(null),
    scheme: hello.theme?.scheme === "dark" ? "dark" : "light",
    rev: null,
    ui: { loading: true, denied: !can("notes.read"), sheet: null, colors: false, toast: null },
  };
  let t_ = t;
  let pressBusy = 0;
  let dirty = false;
  let toastTimer = null;
  let running = 0;
  const queued = new Set();
  const presses = new Map();

  const wall = () => wallNotes([...s.notes.values()], s.prefs);

  function render() {
    if (pressBusy > 0) {
      dirty = true;
      return;
    }
    dirty = false;
    env.render(view(s, t_, actions, wall()));
  }

  function toast(message) {
    s.ui.toast = message;
    if (toastTimer !== null) env.clearTimer(toastTimer);
    toastTimer = env.setTimer(() => {
      s.ui.toast = null;
      toastTimer = null;
      render();
    }, 4000);
  }

  async function savePrefs() {
    if (!can("storage")) return;
    try {
      await client.call("storage.set", { key: PREFS_KEY, value: s.prefs });
    } catch {
      /* the wall still works, only the order is not remembered */
    }
  }

  async function loadSnapshot() {
    const notes = new Map();
    let cursor;
    let rev = null;
    do {
      const page = await client.call("notes.snapshot", cursor ? { cursor } : {});
      rev = page.rev;
      for (const n of page.notes) notes.set(n.id, n);
      cursor = page.cursor ?? null;
    } while (cursor);
    s.notes = notes;
    s.rev = rev;
    for (const id of s.texts.keys()) if (!notes.has(id)) s.texts.delete(id);
  }

  async function refresh() {
    try {
      await loadSnapshot();
    } catch {
      /* keep what is shown */
    }
    render();
    loadPreviews();
  }

  function onChanged(d) {
    if (s.rev !== null && d.fromRev !== s.rev) {
      void refresh();
      return;
    }
    for (const n of d.notes) s.notes.set(n.id, n);
    for (const id of d.removed) {
      s.notes.delete(id);
      s.texts.delete(id);
    }
    s.rev = d.rev;
    if (s.ui.sheet && !s.notes.has(s.ui.sheet)) s.ui.sheet = null;
    render();
    loadPreviews();
  }

  function loadPreviews() {
    if (!can("notes.read.text")) return;
    for (const n of wall()) {
      const have = s.texts.get(n.id);
      if (!have || have.rev !== n.rev) queued.add(n.id);
    }
    pump();
  }

  function pump() {
    while (running < PREVIEW_CONCURRENCY && queued.size) {
      const id = queued.values().next().value;
      queued.delete(id);
      running++;
      void client
        .call("notes.getText", { id })
        .then((r) => {
          s.texts.set(id, { rev: r.rev, text: r.text });
          render();
        })
        .catch(() => {
          /* the sticky keeps showing only its title */
        })
        .finally(() => {
          running--;
          pump();
        });
    }
  }

  async function writeKeys(id, keys) {
    const n = s.notes.get(id);
    if (!n) return false;
    let r;
    try {
      r = await client.call("items.apply", { noteId: id, noteRev: n.rev, ops: [{ op: "setNoteKeys", keys }] });
    } catch {
      toast(t_("failed"));
      render();
      return false;
    }
    if (r.status === "ok") {
      s.notes.set(id, { ...n, ...keys, rev: r.rev ?? n.rev });
      render();
      loadPreviews();
      return true;
    }
    toast(r.status === "read-only" ? t_("readOnly") : r.status === "failed" ? t_("failed") : t_("changed"));
    if (r.status === "stale" || r.status === "conflict") await refresh();
    else render();
    return false;
  }

  const actions = {
    press(id) {
      let p = presses.get(id);
      if (!p) {
        p = createPress({
          onLong: () => actions.openSheet(id),
          setTimer: env.setTimer,
          clearTimer: env.clearTimer,
          onBusy: (busy) => {
            pressBusy = Math.max(0, pressBusy + (busy ? 1 : -1));
            if (pressBusy === 0 && dirty) render();
          },
        });
        presses.set(id, p);
      }
      return p;
    },
    open(id) {
      s.ui.sheet = null;
      s.ui.colors = false;
      render();
      void client.call("ui.openNote", { id }).catch(() => {});
    },
    openSheet(id) {
      s.ui.sheet = id;
      s.ui.colors = false;
      render();
    },
    closeSheet() {
      s.ui.sheet = null;
      s.ui.colors = false;
      render();
    },
    toggleColors() {
      s.ui.colors = !s.ui.colors;
      render();
    },
    async togglePin(id) {
      const n = s.notes.get(id);
      if (!n) return;
      const ok = await writeKeys(id, { pinned: !n.pinned });
      if (ok) actions.closeSheet();
    },
    async setColor(id, color) {
      await writeKeys(id, { color });
    },
    move(id, dir) {
      const ids = wall().map((n) => n.id);
      s.prefs.order = moveInOrder(s.prefs.order, ids, id, dir);
      render();
      void savePrefs();
    },
    setFilter(key) {
      s.prefs.filter = parseFilterKey(key);
      render();
      loadPreviews();
      void savePrefs();
    },
  };

  return {
    state: s,
    actions,
    wall,
    async start() {
      render();
      if (can("storage")) {
        try {
          s.prefs = normalizePrefs((await client.call("storage.get", { key: PREFS_KEY })).value);
        } catch {
          /* defaults */
        }
      }
      if (s.ui.denied) {
        s.ui.loading = false;
        render();
        return;
      }
      client.on("notes.changed", onChanged);
      client.on("theme", (d) => {
        s.scheme = d.scheme === "dark" ? "dark" : "light";
        env.theme?.(d);
        render();
      });
      client.on("locale", (d) => {
        t_ = makeT(d.locale);
        render();
      });
      env.theme?.(hello.theme);
      try {
        await loadSnapshot();
        await client.call("notes.subscribe", {});
      } catch {
        s.ui.denied = true;
      }
      s.ui.loading = false;
      render();
      loadPreviews();
    },
    filterKey: () => filterKey(s.prefs.filter),
  };
}
