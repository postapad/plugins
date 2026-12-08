// The cat: lives in the strip under the note list. Cosmetic only. It learns one thing about the user, "typing on/off"
// (editor.activity), and never sees note text. Needs and look are kept in the plugin's own storage.
import { h, mount } from "./dom.js";
import styles from "./cat-base-css.js";
import { CatArt, Bowl, Box, Heart } from "./CatArt.tsx";
import { RealisticDefs } from "./art-realistic.tsx";
import {
  advance, canPlay, catchFeather, catchUp, defaultPet, eatBowl, fillBowl, finishPlay, fullness, giveTreat, hideCat,
  isHidden, isHungry, isStuffed, isTired, isVeryHungry, moveBowl, normalizePet, petCat, placeBowl, removeBowl, showCat,
} from "./pet.ts";
import { PARTY_MS, catReducer, initialCat, purrLevel } from "./state.ts";

const SIZES = { small: 40, medium: 64, large: 96 };
const ARTS = ["simple", "realistic"];
const COATS = ["tabby", "orange", "black", "white", "gray", "calico"];
const HOLD_MS = 450;
const MOVE_PX = 6;
const STATUS_HOVER_MS = 1000;
const SAVE_EVERY_MS = 5000;
const IDLE_OFF_MS = 2 * 60 * 1000;
const SESSION_MIN_MS = 5000;
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];

// ---- strings (en, ko)
const KO = {
  "Cat — pet": "고양이 — 쓰다듬기", "Cat toys and food": "고양이 장난감과 먹이",
  "Place bowl": "밥그릇 놓기", "Remove bowl": "밥그릇 치우기", "Fill bowl": "밥그릇 채우기", "Treat": "간식",
  "Teaser wand": "낚싯대 장난감", "Laser dot": "레이저 점", "Status": "상태", "Cat status": "고양이 상태",
  "Hide cat for 1 hour": "고양이 1시간 숨기기", "Summon": "이리 오게 하기", "Size": "크기", "Look": "스타일", "Coat": "털색",
  "Small": "작게", "Medium": "보통", "Large": "크게", "Simple": "단순", "Realistic": "사실적", "Orange": "치즈",
  "Black": "검정", "White": "흰색", "Gray": "회색", "Calico": "삼색", "Tabby": "고등어 태비", "Fullness": "포만감",
  "Energy": "기운", "Affection": "애정", "Food bowl, full": "밥그릇(가득 참)",
  "Food bowl, empty: click to fill": "밥그릇(비어 있음): 클릭해서 채우기", "Kitten party": "아기 고양이 파티",
};
let lang = "en";
const t = (s) => (lang.startsWith("ko") && KO[s]) || s;

// ---- host channel (the plugin protocol of docs/PLUGINS.md, section 5)
let port = null;
let nextId = 1;
const pending = new Map();
const listeners = new Map();
let onCommand = null;

function call(method, params) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    port.postMessage({ id, method, params });
  });
}
function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
}
function receive(e) {
  const m = e.data;
  if (!m || typeof m !== "object") return;
  if (typeof m.event === "string") {
    for (const fn of listeners.get(m.event) ?? []) fn(m.data);
  } else if (typeof m.method === "string") {
    const reply = (body) => port.postMessage({ id: m.id, ...body });
    if (m.method === "ping") reply({ result: {} });
    else if (m.method === "command.run" && onCommand) {
      Promise.resolve(onCommand(m.params && m.params.id)).then(
        () => reply({ result: {} }),
        () => reply({ error: { code: "failed" } }),
      );
    } else reply({ error: { code: "unsupported" } });
  } else {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.code));
    else p.resolve(m.result);
  }
}

async function getStored(key) {
  try {
    return (await call("storage.get", { key })).value;
  } catch {
    return null;
  }
}
const setStored = (key, value) => call("storage.set", { key, value }).catch(() => {});

// ---- the cat's needs (saved at most every 5 s and when the frame is hidden)
let pet = null;
let petDirty = false;
let petTimer = 0;
let petLastSave = 0;
const getPet = () => pet;
function flushPet() {
  clearTimeout(petTimer);
  petTimer = 0;
  if (!petDirty) return;
  petDirty = false;
  petLastSave = Date.now();
  void setStored("pet", pet);
}
function updatePet(fn) {
  const next = fn(pet);
  if (next === pet) return pet;
  pet = next;
  petDirty = true;
  if (!petTimer) petTimer = setTimeout(flushPet, Math.max(0, SAVE_EVERY_MS - (Date.now() - petLastSave)));
  return next;
}

// ---- look
let look = { size: "medium", art: "realistic", coat: "tabby" };
function setLook(patch) {
  look = { ...look, ...patch };
  void setStored("look", look);
  rebuildFloor();
}
const cycle = (list, v) => list[(list.indexOf(v) + 1) % list.length];

// ---- toys and the pointer (strip coordinates)
const toys = { px: 0, py: 0, moved: 0, tipX: 0, h: 0, speed: 0, stillSince: 0, near: false, playMs: 0 };
const ui = { mode: "off", tray: false };
function endSession(kind) {
  const ms = toys.playMs;
  toys.playMs = 0;
  if (ms >= SESSION_MIN_MS) updatePet((p) => finishPlay(p, kind === "laser" ? 2 : 5));
}
function setToy(mode) {
  if (ui.mode === mode) return;
  if (ui.mode !== "off") endSession(ui.mode);
  toys.moved = Date.now();
  ui.mode = mode;
}
const toggleToy = (m) => setToy(ui.mode === m ? "off" : m);
const reduced = () => globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isNight = (d) => d.getHours() < 5;

// ---- actions (tray, commands)
const critterSubs = new Set();
const emit = (e) => critterSubs.forEach((f) => f(e));
const spot = () => 0.15 + Math.random() * 0.7;
const actions = {
  placeBowl: () => updatePet((p) => (p.bowl ? p : placeBowl(p, spot()))),
  removeBowl: () => updatePet(removeBowl),
  feed: () => {
    actions.placeBowl();
    updatePet((p) => fillBowl(p).pet);
  },
  treat: () => emit("treat"),
  hide: () => {
    setToy("off");
    updatePet((p) => hideCat(p, Date.now()));
  },
  summon: () => {
    updatePet(showCat);
    emit("summon");
  },
  status: () => showStatusCard(),
};

// ---- the floor
let root = null;
let floor = null;
let floorLoop = 0;
let critters = [];
let kittenTimer = 0;
let bowlEl = null;
let bowlKey = "";
let toyLayer = null;
let trayEl = null;
let pawEl = null;
let statusEl = null;
let statusTimer = 0;
const sheet = new CSSStyleSheet();
const px = () => SIZES[look.size] ?? SIZES.medium;

class Critter {
  constructor(main, size) {
    this.main = main;
    this.width = main ? size : Math.round(size * 0.55);
    const w = floor.clientWidth || 200;
    this.s = initialCat(Date.now(), Math.max(0, Math.random() * (w - this.width) * (main ? 0.4 : 1) + (main ? w * 0.3 : 0)));
    this.lift = 0;
    this.drag = null;
    this.suppress = false;
    this.stroke = { x: 0, dir: 0 };
    this.applied = 0;
    this.catchesSeen = 0;
    this.hover = 0;
    this.heartKey = "";
    this.artKey = "";
    this.last = performance.now();
    this.actor = h("div", { class: "cat-actor", "data-testid": main ? "cat" : "kitten" });
    this.btn = h("button", { type: "button", class: "cat-btn", "data-testid": main ? "cat-button" : "kitten-button", "aria-label": t("Cat — pet") });
    this.hearts = null;
    this.treatEl = null;
    this.boxEl = null;
    this.actor.append(this.btn);
    floor.append(this.actor);
    this.wire();
    this.off = (e) => this.onBus(e);
    if (main) critterSubs.add(this.off);
  }
  destroy() {
    critterSubs.delete(this.off);
    clearTimeout(this.hover);
    clearTimeout(this.drag?.timer);
    this.actor.remove();
    this.treatEl?.remove();
    this.boxEl?.remove();
  }
  dispatch(e) {
    this.s = catReducer(this.s, e);
  }
  maxX() {
    return Math.max(0, floor.clientWidth - this.width);
  }
  onBus(e) {
    const now = Date.now();
    if (e === "treat") {
      const r = giveTreat(getPet(), now);
      updatePet(() => r.pet);
      const max = this.maxX();
      const cur = this.s.x;
      const x = clampN(cur + (cur < max / 2 ? 1 : -1) * (this.width * 1.6 + Math.random() * 120), 0, max);
      this.dispatch({ type: "treat", now, x, accept: r.accepted });
    } else this.dispatch({ type: e, now });
  }
  room() {
    return Math.max(0, floor.clientHeight - this.actor.offsetHeight - 4);
  }
  place(e) {
    const r = floor.getBoundingClientRect();
    this.dispatch({ type: "drag", x: clampN(e.clientX - r.left - this.width / 2, 0, this.maxX()) });
    this.lift = Math.min(this.room(), this.width * 0.9, Math.max(this.width * 0.25, r.bottom - e.clientY - this.width * 0.2));
  }
  grab(e) {
    const d = this.drag;
    if (!d || d.grabbed) return;
    d.grabbed = true;
    clearTimeout(d.timer);
    try {
      this.btn.setPointerCapture(d.id);
    } catch {
      /* capture is only a nicety */
    }
    this.dispatch({ type: "grab", now: Date.now() });
    this.place(e);
  }
  release() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    clearTimeout(d.timer);
    if (d.grabbed) {
      if (d.touch && d.far < 12 && this.main) actions.status();
      this.suppress = true;
      setTimeout(() => (this.suppress = false), 0);
      this.lift = 0;
      this.dispatch({ type: "drop", now: Date.now() });
    }
  }
  wire() {
    const b = this.btn;
    b.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const touch = e.pointerType !== "mouse";
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* capture is only a nicety */
      }
      const timer = touch ? setTimeout(() => this.grab(e), HOLD_MS) : 0;
      this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, grabbed: false, touch, timer, far: 0 };
    });
    b.addEventListener("pointerenter", (e) => {
      if (!this.main || e.pointerType !== "mouse") return;
      clearTimeout(this.hover);
      this.hover = setTimeout(actions.status, STATUS_HOVER_MS);
    });
    b.addEventListener("pointerleave", () => clearTimeout(this.hover));
    b.addEventListener("pointermove", (e) => {
      const dr = this.drag;
      if (dr) dr.far = Math.max(dr.far, Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy));
      if (dr?.grabbed) return void this.place(e);
      if (dr && !dr.touch && Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) > MOVE_PX) return void this.grab(e);
      if (dr?.touch && Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) > 10) clearTimeout(dr.timer);
      const dx = e.clientX - this.stroke.x;
      if (Math.abs(dx) < 5) return;
      const dir = Math.sign(dx);
      if (this.stroke.dir !== 0 && dir !== this.stroke.dir) this.dispatch({ type: "stroke", now: Date.now() });
      this.stroke = { x: e.clientX, dir };
    });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => this.release());
    b.addEventListener("click", () => {
      if (this.suppress) return;
      if (this.main) updatePet((p) => petCat(p, Date.now()));
      this.dispatch({ type: "click", now: Date.now(), roll: Math.random() });
    });
    b.addEventListener("dblclick", () => this.dispatch({ type: "dblclick", now: Date.now(), roll: Math.random() }));
  }
  /** What the main cat is told each frame: its needs, the bowl, the pointer and the toy in use. */
  needs(max, now) {
    const p = getPet();
    const r = floor.getBoundingClientRect();
    let toy = null;
    if (ui.mode !== "off") {
      toy = { kind: ui.mode, x: toys.tipX, h: toys.h, speed: toys.speed, still: now - toys.stillSince, near: toys.near, interest: 0 };
    }
    return {
      hungry: isHungry(p), veryHungry: isVeryHungry(p), stuffed: isStuffed(p), tired: isTired(p), canPlay: canPlay(p),
      bowlX: p.bowl ? p.bowl.x * max : null, bowlFood: p.bowl?.food ?? false,
      pointerX: toys.py > r.top && toys.py < r.bottom ? clampN(toys.px - r.left - this.width / 2, 0, max) : null,
      toy, ateApplied: this.applied,
    };
  }
  tick(nowMs) {
    const dt = Math.min(100, nowMs - this.last);
    this.last = nowMs;
    const max = this.maxX();
    if (this.s.x > max) this.dispatch({ type: "fit", max });
    const now = Date.now();
    this.dispatch({
      type: "tick", now, dt, max, speed: this.width * 0.9, roll: Math.random(), roll2: Math.random(),
      night: isNight(new Date()), still: reduced(), needs: this.main ? this.needs(max, now) : undefined,
    });
    if (this.main) {
      if (this.s.ate > this.applied) {
        this.applied = this.s.ate;
        updatePet(eatBowl);
      }
      if (this.s.catches !== this.catchesSeen) {
        this.catchesSeen = this.s.catches;
        updatePet(catchFeather);
      }
    }
    this.render(now);
  }
  render(now) {
    const s = this.s;
    const purr = purrLevel(s, now);
    const hat = new Date(now).getMonth() === 11;
    const key = `${look.art}:${hat}`;
    if (key !== this.artKey) {
      this.artKey = key;
      mount(this.btn, CatArt({ art: look.art, hat }));
    }
    const jump = s.pose === "jump" ? Math.sin(Math.PI * clampN(1 - (s.poseUntil - now) / 800, 0, 1)) * Math.min(this.width * 1.1, this.room()) : 0;
    const a = this.actor;
    a.dataset.pose = s.pose;
    a.dataset.goal = s.goal;
    a.dataset.purr = String(purr);
    a.dataset.landing = String(s.landUntil > now);
    a.style.width = `${this.width}px`;
    a.style.transform = `translate(${s.x}px, ${-(this.lift + jump)}px)`;
    this.btn.style.transform = `scaleX(${s.dir})`;
    const hearts = purr === 2 ? 5 : purr === 1 ? 3 : 0;
    const hk = `${s.pets}:${hearts}`;
    if (hk !== this.heartKey) {
      this.heartKey = hk;
      this.hearts?.remove();
      this.hearts = null;
      if (hearts > 0) {
        this.hearts = h("div", { class: "cat-hearts", "data-testid": this.main ? "cat-purr" : null });
        for (let i = 0; i < hearts; i++) this.hearts.append(h("span", { style: { "--i": i } }, Heart()));
        a.append(this.hearts);
      }
    }
    const showTreat = s.treat !== null && s.eatKind === "none";
    if (showTreat && !this.treatEl) {
      this.treatEl = h("div", { class: "cat-prop cat-treat" });
      floor.append(this.treatEl);
    } else if (!showTreat && this.treatEl) {
      this.treatEl.remove();
      this.treatEl = null;
    }
    if (this.treatEl) this.treatEl.style.transform = `translateX(${s.treat + this.width * 0.7}px)`;
    if (s.box !== null && !this.boxEl) {
      this.boxEl = h("div", { class: "cat-prop cat-prop-front" }, Box({ art: look.art }));
      floor.append(this.boxEl);
    } else if (s.box === null && this.boxEl) {
      this.boxEl.remove();
      this.boxEl = null;
    }
    if (this.boxEl) {
      this.boxEl.style.transform = `translateX(${s.box - this.width * 0.1}px)`;
      this.boxEl.style.width = `${this.width * 1.2}px`;
    }
  }
}

function rebuildFloor() {
  critters.forEach((c) => c.destroy());
  critters = [];
  cancelAnimationFrame(floorLoop);
  clearTimeout(kittenTimer);
  mount(root);
  floor = h("div", {
    class: "cat-floor", "data-testid": "cat-floor", "data-art": look.art, "data-coat": look.coat, "data-size": look.size,
    style: { "--cat-w": `${px()}px` },
  });
  root.append(floor);
  if (look.art === "realistic") floor.append(RealisticDefs());
  bowlEl = null;
  bowlKey = "";
  toyLayer = null;
  statusEl = null;
  trayEl = null;
  critters.push(new Critter(true, px()));
  pawEl = h(
    "button",
    {
      type: "button", class: "cat-paw", "data-testid": "cat-tray-button", "aria-label": t("Cat toys and food"),
      "aria-expanded": String(ui.tray),
      onClick: () => {
        ui.tray = !ui.tray;
        refreshTray();
      },
    },
    h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" },
      h("ellipse", { cx: 12, cy: 16.5, rx: 5, ry: 4 }), h("ellipse", { cx: 5.5, cy: 10, rx: 2, ry: 2.6 }),
      h("ellipse", { cx: 9.5, cy: 5.8, rx: 2, ry: 2.7 }), h("ellipse", { cx: 14.5, cy: 5.8, rx: 2, ry: 2.7 }),
      h("ellipse", { cx: 18.5, cy: 10, rx: 2, ry: 2.6 })),
  );
  floor.append(pawEl);
  refreshTray();
  const frame = (ms) => {
    syncHidden();
    if (!floor.hidden) {
      for (const c of critters) c.tick(ms);
      drawBowl();
      drawToy();
    }
    floorLoop = requestAnimationFrame(frame);
  };
  floorLoop = requestAnimationFrame(frame);
}

function syncHidden() {
  const hidden = isHidden(getPet(), Date.now());
  if (floor.hidden === hidden) return;
  floor.hidden = hidden;
  if (hidden) {
    ui.tray = false;
    hideStatus();
    refreshTray();
  } else critters.forEach((c) => (c.last = performance.now()));
}

function startParty() {
  if (critters.length > 1 || floor.hidden) return;
  const extra = 2 + (Math.random() < 0.5 ? 1 : 0);
  for (let i = 0; i < extra; i++) critters.push(new Critter(false, px()));
  floor.dataset.party = "true";
  clearTimeout(kittenTimer);
  kittenTimer = setTimeout(() => {
    critters.slice(1).forEach((c) => c.destroy());
    critters = critters.slice(0, 1);
    floor.dataset.party = "false";
  }, PARTY_MS);
}

function drawBowl() {
  const bowl = getPet().bowl;
  const key = bowl ? `${look.art}:${bowl.food}` : "";
  if (key !== bowlKey) {
    bowlKey = key;
    bowlEl?.remove();
    bowlEl = null;
    if (bowl) {
      bowlEl = h("div", { class: "cat-prop cat-bowl-prop" });
      const btn = h("button", {
        type: "button", class: "cat-bowl-btn", "data-testid": "cat-bowl", "data-food": String(bowl.food),
        "aria-label": bowl.food ? t("Food bowl, full") : t("Food bowl, empty: click to fill"),
      }, Bowl({ food: bowl.food, art: look.art }));
      let drag = null;
      let suppress = false;
      btn.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        btn.setPointerCapture(e.pointerId);
        drag = { sx: e.clientX, sy: e.clientY, moved: false, off: false };
      });
      btn.addEventListener("pointermove", (e) => {
        if (!drag) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
        drag.moved = true;
        const r = floor.getBoundingClientRect();
        const max = Math.max(1, floor.clientWidth - px());
        updatePet((p) => moveBowl(p, clampN((e.clientX - r.left - px() * 0.775) / max, 0, 1)));
        drag.off = e.clientY < r.top - 24 || e.clientY > r.bottom + 24 || e.clientX < r.left - 24 || e.clientX > r.right + 24;
      });
      btn.addEventListener("pointerup", () => {
        const d = drag;
        drag = null;
        if (!d?.moved) return;
        suppress = true;
        setTimeout(() => (suppress = false), 0);
        if (d.off) actions.removeBowl();
      });
      btn.addEventListener("pointercancel", () => (drag = null));
      btn.addEventListener("click", () => {
        if (suppress) return;
        if (fillBowl(getPet()).filled) updatePet((p) => fillBowl(p).pet);
        else btn.dataset.shake = String(Number(btn.dataset.shake || 0) + 1);
      });
      bowlEl.append(btn);
      floor.append(bowlEl);
    }
  }
  if (bowlEl && bowl) bowlEl.style.setProperty("--bx", String(bowl.x));
}

// The wand and the laser follow the pointer inside the strip.
function drawToy() {
  if (ui.mode === "off") {
    toyLayer?.remove();
    toyLayer = null;
    toys.near = false;
    return;
  }
  const r = floor.getBoundingClientRect();
  if (!toyLayer || toyLayer.dataset.mode !== ui.mode) {
    toyLayer?.remove();
    const tip =
      ui.mode === "wand"
        ? h("g", {},
            h("path", { class: "cat-feather-vane", d: "M0 0C-9 8 -10 26 0 44C10 26 9 8 0 0Z" }),
            h("path", { class: "cat-feather-quill", d: "M0 -3V38M0 12l-5 5M0 20l5 5M0 28l-4 4" }))
        : h("circle", { class: "cat-laser", r: Math.max(4, px() * 0.05) });
    toyLayer = h("svg", {
      class: "cat-toylayer", "data-testid": ui.mode === "wand" ? "cat-wand" : "cat-laser", "aria-hidden": "true",
      focusable: "false", "data-mode": ui.mode,
    }, tip);
    floor.append(toyLayer);
    toys.stillSince = Date.now();
  }
  const tip = toyLayer.firstChild;
  const tx = toys.px - r.left;
  const ty = ui.mode === "wand" ? toys.py - r.top : r.height - 7;
  const v = Math.hypot(tx - toys.tipX, ty - (r.height - toys.h)) / 0.016;
  toys.speed = toys.speed * 0.8 + v * 0.2;
  if (toys.speed > 15) toys.stillSince = Date.now();
  toys.tipX = tx;
  if (ui.mode === "wand") {
    toys.h = Math.max(0, r.height - ty);
    toys.near = toys.h < px() * 3.2;
    tip.setAttribute("transform", `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${(px() / 100).toFixed(2)})`);
  } else {
    toys.h = 0;
    toys.near = true;
    tip.setAttribute("cx", tx.toFixed(1));
    tip.setAttribute("cy", String(ty));
  }
  if (Date.now() - toys.moved > IDLE_OFF_MS) setToy("off");
}

// ---- tray and status card
const NAMES = {
  small: "Small", medium: "Medium", large: "Large", simple: "Simple", realistic: "Realistic", tabby: "Tabby", orange: "Orange",
  black: "Black", white: "White", gray: "Gray", calico: "Calico",
};
function refreshTray() {
  pawEl?.setAttribute("aria-expanded", String(ui.tray));
  trayEl?.remove();
  trayEl = null;
  if (!ui.tray) return;
  const p = getPet();
  const entry = (label, run, pressed, keepOpen) =>
    h("button", {
      type: "button", class: "cat-tray-item", "aria-pressed": pressed === undefined ? null : String(pressed),
      onClick: () => {
        if (!keepOpen) ui.tray = false;
        run();
        if (!keepOpen) refreshTray();
      },
    }, label);
  trayEl = h("div", { class: "cat-tray", "data-testid": "cat-tray", role: "group", "aria-label": t("Cat toys and food") },
    entry(p.bowl ? t("Remove bowl") : t("Place bowl"), () => (p.bowl ? actions.removeBowl() : actions.placeBowl())),
    p.bowl ? entry(t("Fill bowl"), actions.feed) : null,
    entry(t("Treat"), actions.treat),
    entry(t("Teaser wand"), () => toggleToy("wand"), ui.mode === "wand"),
    entry(t("Laser dot"), () => toggleToy("laser"), ui.mode === "laser"),
    entry(t("Status"), actions.status),
    entry(t("Summon"), actions.summon),
    entry(t("Hide cat for 1 hour"), actions.hide),
    entry(t("Kitten party"), startParty),
    entry(`${t("Size")}: ${t(NAMES[look.size])}`, () => setLook({ size: cycle(Object.keys(SIZES), look.size) }), undefined, true),
    entry(`${t("Look")}: ${t(NAMES[look.art])}`, () => setLook({ art: cycle(ARTS, look.art) }), undefined, true),
    look.art === "realistic"
      ? entry(`${t("Coat")}: ${t(NAMES[look.coat])}`, () => setLook({ coat: cycle(COATS, look.coat) }), undefined, true)
      : null,
  );
  floor.append(trayEl);
}
function hideStatus() {
  clearTimeout(statusTimer);
  statusEl?.remove();
  statusEl = null;
}
function bar(id, label, value, icon) {
  return h("div", { class: "cat-stat" },
    h("svg", { viewBox: "0 0 16 16", class: "cat-stat-icon", "aria-hidden": "true", focusable: "false" }, h("path", { d: icon })),
    h("span", { class: "cat-stat-label" }, label),
    h("div", {
      class: "cat-bar", role: "meter", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100,
      "aria-valuenow": Math.round(value), "data-testid": `cat-bar-${id}`,
    }, h("div", { class: "cat-bar-fill", style: { width: `${Math.round(value)}%` } })));
}
function showStatusCard() {
  hideStatus();
  const p = getPet();
  statusEl = h("div", { class: "cat-status", "data-testid": "cat-status", role: "group", "aria-label": t("Cat status") },
    bar("fullness", t("Fullness"), fullness(p), "M2 7h12c0 4-2.6 7-6 7S2 11 2 7zM5 5c0-1.5 1-1.5 1-3M9 5c0-1.5 1-1.5 1-3"),
    bar("energy", t("Energy"), p.energy, "M9 1L3 9h4l-1 6 6-8H8z"),
    bar("affection", t("Affection"), p.affection, "M8 14C2 10 1 6.500 3 4.500c1.500-1.500 3.500-.800 5 1 1.500-1.800 3.500-2.500 5-1 2 2 1 5.500-5 9.500z"));
  floor.append(statusEl);
  statusTimer = setTimeout(hideStatus, 6000);
}

const isEditable = (el) => !!el && (el.isContentEditable || ["TEXTAREA", "SELECT", "INPUT"].includes(el.tagName));
const inside = (e, sel) => e.target instanceof Element && !!e.target.closest(sel);

// ---- boot
export async function activate(p) {
  port = p;
  port.onmessage = receive;
  port.start?.();
  const hello = await call("plugin.hello", { api: "1.0" });
  lang = hello.locale || "en";
  const applyTheme = (th) => {
    const rs = document.documentElement.style;
    for (const [k, v] of Object.entries(th.tokens ?? {})) rs.setProperty(k, v);
    rs.setProperty("color-scheme", th.scheme === "dark" ? "dark" : "light");
  };
  applyTheme(hello.theme);
  on("theme", applyTheme);
  on("locale", (d) => {
    lang = d.locale || "en";
    if (floor) rebuildFloor();
  });

  // Commands run in the plugin's hidden frame, which cannot reach the strip: they leave a request in storage.
  if (hello.surface.kind !== "slot") {
    onCommand = (id) => setStored("inbox", { seq: Date.now(), action: String(id) });
    return;
  }

  const now = Date.now();
  const savedPet = await getStored("pet");
  pet = savedPet ? catchUp(normalizePet(savedPet, now), now) : defaultPet(now);
  const sl = await getStored("look");
  if (sl && typeof sl === "object") {
    look = {
      size: sl.size in SIZES ? sl.size : look.size,
      art: ARTS.includes(sl.art) ? sl.art : look.art,
      coat: COATS.includes(sl.coat) ? sl.coat : look.coat,
    };
  }
  sheet.replaceSync(styles + STRIP_CSS);
  document.adoptedStyleSheets = [sheet];
  root = h("div", { class: "cat-root" });
  document.body.append(root);
  rebuildFloor();

  // The needs follow the clock (sleeping restores energy, play drains it).
  setInterval(() => {
    const c = critters[0];
    if (!c) return;
    const n = Date.now();
    const pose = c.s.pose;
    const playing = ui.mode !== "off" && (pose === "run" || pose === "crouch" || pose === "pounce" || pose === "jump" || (pose === "paw" && c.s.goal === "bat"));
    updatePet((q) => (n - q.at > 5000 ? advance(q, n, { sleeping: false, playing: false }) : advance(q, n, { sleeping: pose === "sleep", playing })));
    if (playing) toys.playMs += 1000;
    updatePet((q) => (q.hiddenUntil !== 0 && q.hiddenUntil <= n ? { ...q, hiddenUntil: 0 } : q));
  }, 1000);
  addEventListener("pagehide", flushPet);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushPet();
  });

  // What the user does: typing on/off and the current note (never text), told by the app.
  let lastActivity = 0;
  const activity = () => {
    const n = Date.now();
    if (n - lastActivity < 250) return;
    lastActivity = n;
    critters[0]?.dispatch({ type: "activity", now: n, roll: Math.random() });
  };
  let typing = false;
  on("editor.activity", (d) => {
    typing = !!d.typing;
    if (typing) activity();
  });
  on("editor.note", activity);
  setInterval(() => {
    if (typing) activity();
  }, 1000);
  try {
    typing = !!(await call("editor.subscribe", {})).typing;
  } catch {
    /* not granted: the cat just does not notice typing */
  }

  document.addEventListener("pointerdown", (e) => {
    if (!inside(e, ".cat-btn")) activity();
    if (ui.tray && !inside(e, ".cat-tray, .cat-paw")) {
      ui.tray = false;
      refreshTray();
    }
    if (statusEl && !inside(e, ".cat-status, .cat-btn")) hideStatus();
  }, true);

  // Pointer toys, and the back-and-forth wiggle over the strip.
  const w = { x: 0, dir: 0, revs: [] };
  document.addEventListener("pointermove", (e) => {
    toys.px = e.clientX;
    toys.py = e.clientY;
    toys.moved = Date.now();
    if (e.pointerType !== "mouse" || e.buttons !== 0) return;
    const dx = e.clientX - w.x;
    if (Math.abs(dx) < 6) return;
    const dir = Math.sign(dx);
    w.x = e.clientX;
    const n = Date.now();
    if (w.dir !== 0 && dir !== w.dir) w.revs.push(n);
    w.dir = dir;
    w.revs = w.revs.filter((r) => n - r <= 700);
    if (w.revs.length < 5) return;
    w.revs = [];
    const r = floor.getBoundingClientRect();
    critters[0]?.dispatch({ type: "wiggle", now: n, px: e.clientX - r.left - px() / 2 });
  }, true);
  let idx = 0;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (ui.tray) {
        ui.tray = false;
        refreshTray();
      } else if (statusEl) hideStatus();
      else setToy("off");
    }
    if (isEditable(e.target)) {
      idx = 0;
      return;
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    idx = k === KONAMI[idx] ? idx + 1 : k === KONAMI[0] ? 1 : 0;
    if (idx === KONAMI.length) {
      idx = 0;
      startParty();
    }
  });

  // Requests left by the plugin's commands.
  let seen = Date.now();
  setInterval(async () => {
    const req = await getStored("inbox");
    if (!req || typeof req.seq !== "number" || req.seq <= seen) return;
    seen = req.seq;
    const run = actions[req.action];
    if (run) run();
  }, 1000);
}

const STRIP_CSS = `
:root { --surface: #fff; --surface-2: #f4f4f5; --text: #1f2328; --text-muted: #59636e; --border: #d0d7de; --border-strong: #8c959f;
  --accent-solid: #0969da; --radius-sm: 4px; --radius-md: 8px; --space-1: 4px; --fs-xs: 12px; --focus: #0969da; --focus-w: 2px;
  --z-sheet: 3; --shadow-md: 0 2px 8px rgba(0,0,0,.25); --font-ui: system-ui, sans-serif; }
html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; color: var(--text); font: 13px var(--font-ui); }
.cat-root { position: absolute; inset: 0; }
.cat-floor { position: absolute; inset: 0; height: auto; z-index: 0; overflow: hidden; pointer-events: none; }
.cat-floor[hidden] { display: none; }
.cat-toylayer { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }
.cat-tray, .cat-status { position: absolute; bottom: 40px; max-height: calc(100% - 46px); overflow: auto; }
.cat-status { left: 6px; }
.cat-tray { right: 6px; }
`;
