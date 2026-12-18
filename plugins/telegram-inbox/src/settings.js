// The settings page (plugin API 1.2, surface "settings"): the connection mode, the Bot host pairing and the Direct setup.
// DOM built with createElement and textContent only. The bot token is typed into one field, handed to the controller and
// cleared at once; it is never shown again.

import { DEFAULT_INTERVAL_MIN, Controller } from "./controller.js";
import { DirectController, PAIR_MS, showCode } from "./direct.js";
import { h } from "./dom.js";
import { errorText } from "./i18n.js";
import { readSetup } from "./session.js";

const INTERVALS = [1, 5, 15, 60];

export async function mountSettings({ client, t, locale, deviceName }) {
  const host = new Controller(client, { deviceName, passive: true });
  const direct = new DirectController(client, { deviceName, locale, passive: true, pairOnly: true });
  await host.start();
  const setup = await readSetup(client);
  let mode = setup.mode;
  direct.suspended = mode !== "direct";
  await direct.start({ loop: true });

  const root = h("div", { class: "app" });
  document.body.replaceChildren(root);
  let dirty = false;
  let tokenDraft = "";
  let replacing = false;
  let confirmWebhook = false;
  let switchAsk = null;
  const fmt = (ms) => new Date(ms).toLocaleString(locale || undefined);

  async function applyMode(next) {
    switchAsk = null;
    mode = next;
    direct.suspended = next !== "direct";
    await host.setPrefs({ mode: next });
    if (next === "direct") await direct.retry();
    render();
  }

  async function chooseMode(next) {
    if (next === mode) return;
    if (next === "direct" && host.paired) {
      const n = await host.waitingCount();
      if (n > 0) { switchAsk = n; render(); return; }
    }
    await applyMode(next);
  }

  function modePicker() {
    const radio = (value, label) => h("label", { class: "radio" },
      h("input", { type: "radio", name: "mode", value, checked: mode === value, onchange: () => chooseMode(value) }), " ", h("span", {}, label));
    return h("fieldset", { class: "box" },
      h("legend", {}, t("modeTitle")),
      mode ? null : h("div", { class: "small" }, t("chooseMode")),
      radio("host", t("modeHost")),
      radio("direct", t("modeDirect")),
      switchAsk === null ? null : h("div", { class: "notice", role: "alert" },
        h("div", {}, t("switchAsk", { n: switchAsk })),
        h("div", { class: "actions" },
          h("button", { class: "btn primary", type: "button", onclick: () => applyMode("direct") }, t("switchAnyway")),
          h("button", { class: "btn", type: "button", onclick: () => { switchAsk = null; render(); } }, t("keepHost")))));
  }

  // -- Bot host ---------------------------------------------------------------------------------

  function hostPanel() {
    const ctl = host;
    const a = ctl.account;
    const box = h("div", { class: "box" });
    const origin = h("input", { type: "text", id: "host", value: ctl.userOrigin ?? ctl.prefs.origin, autocomplete: "off", spellcheck: "false", disabled: Boolean(a) });
    const name = h("input", { type: "text", id: "dev", value: ctl.prefs.deviceName, autocomplete: "off", maxlength: "64", disabled: Boolean(a) });
    if (!a) {
      box.append(
        h("label", { class: "field", for: "host" }, t("hostUrl"), origin, h("span", { class: "small" }, t("hostHint"))),
        h("div", { class: "small" }, ctl.userOrigin ? t("currentHost", { origin: ctl.userOrigin }) : t("noHost")),
        h("label", { class: "field", for: "dev" }, t("deviceName"), name),
        h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: () => ctl.startPair(origin.value, name.value) }, t("pair"))));
    } else if (ctl.pending) {
      box.append(
        h("div", {}, t("sendPair")),
        h("div", { class: "code" }, a.code ? `/pair ${a.code}` : t("pairing")),
        h("div", { class: "small", role: "status" }, t("waitingPair")),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => ctl.cancelPair() }, t("cancel"))));
    } else {
      box.append(
        h("div", {}, t("pairedWith", { name: a.telegram?.username ? `${a.telegram.name} (@${a.telegram.username})` : a.telegram?.name ?? "Telegram" })),
        h("div", { class: "small" }, t("pairedDevice", { device: a.deviceName ?? "" }) + " · " + a.origin),
        h("label", { class: "field" }, h("span", {}, h("input", { type: "checkbox", checked: ctl.prefs.autoPlace, onchange: (e) => ctl.setPrefs({ autoPlace: e.target.checked }) }), " ", t("autoPlace"))),
        h("label", { class: "field" }, t("interval"),
          h("select", { onchange: (e) => ctl.setPrefs({ intervalMin: Number(e.target.value) }) },
            INTERVALS.map((n) => h("option", { value: String(n), selected: n === (ctl.prefs.intervalMin || DEFAULT_INTERVAL_MIN) }, t("minutes", { n }))))),
        h("div", { class: "actions" }, h("button", { class: "btn danger", type: "button", onclick: () => ctl.unpair() }, t("unpair"))));
    }
    if (ctl.pairError) {
      box.append(h("div", { class: "error", role: "alert" }, errorText(t, ctl.pairError)));
      if (ctl.pairError === "unpair-failed") {
        box.append(h("div", { class: "actions" }, h("button", { class: "btn danger", type: "button", onclick: () => ctl.unpair({ force: true }) }, t("unpairHere"))));
      }
    }
    return box;
  }

  // -- Direct -----------------------------------------------------------------------------------

  function tokenForm() {
    const input = h("input", {
      type: "text", id: "token", value: tokenDraft, autocomplete: "off", spellcheck: "false", autocapitalize: "off",
      oninput: (e) => { tokenDraft = e.target.value; },
    });
    const go = () => {
      const text = tokenDraft;
      tokenDraft = "";
      input.value = "";
      replacing = false;
      direct.connect(text);
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) go(); });
    return [
      h("label", { class: "field", for: "token" }, t("tokenLabel"), input, h("span", { class: "small" }, t("tokenHelp"))),
      h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: go }, t("connect"))),
    ];
  }

  function directPanel() {
    const d = direct;
    const s = d.state;
    const bot = d.bot?.username ?? "";
    const box = h("div", { class: "box" }, h("div", { class: "small" }, t("directWhen")));
    const err = (code) => h("div", { class: "error", role: "alert" }, t(`err${code.replace(/-/g, "")}`));
    if (d.token) box.append(h("div", {}, t("tokenSaved", { bot })));
    switch (s) {
      case "checking": box.append(h("div", { role: "status" }, t("checking"))); break;
      case "no-token": case "bad-token-shape": case "bad-token": case "net-off": case "offline":
        if (!d.token) {
          box.append(...tokenForm());
          if (d.connectError) box.append(err(d.connectError));
          break;
        }
        // falls through: a saved token whose polling stopped
      default: break;
    }
    if (d.token) {
      if (replacing) box.append(...tokenForm(), ...(d.connectError ? [err(d.connectError)] : []));
      if (s === "net-off") box.append(h("div", { class: "error", role: "alert" }, t("netOff")));
      if (s === "webhook") {
        box.append(h("div", {}, t("webhook")));
        if (confirmWebhook) {
          box.append(h("div", { class: "notice", role: "alert" },
            h("div", {}, t("webhookConfirm", { bot })),
            h("div", { class: "actions" },
              h("button", { class: "btn danger", type: "button", onclick: () => { confirmWebhook = false; d.removeWebhook(); } }, t("confirmRemove")),
              h("button", { class: "btn", type: "button", onclick: () => { confirmWebhook = false; render(); } }, t("cancel")))));
        } else {
          box.append(h("div", { class: "actions" },
            h("button", { class: "btn", type: "button", onclick: () => { confirmWebhook = true; render(); } }, t("removeWebhook")),
            h("button", { class: "btn", type: "button", onclick: () => d.retry() }, t("tryAgain"))));
        }
      }
      if (s === "conflict") box.append(h("div", {}, t("conflict")), h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => d.retry() }, t("tryAgain"))));
      if (s === "revoked") box.append(h("div", { class: "error", role: "alert" }, t("revoked2")));
      if (s === "offline") box.append(h("div", {}, t("offline")), h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => d.retry() }, t("tryAgainNow"))));
      if (!d.owner && !d.halt) box.append(...pairingBlock());
      if (d.owner) box.append(...linkedBlock());
      const actions = [];
      if (d.owner) actions.push(h("button", { class: "btn", type: "button", onclick: () => d.unlink() }, t("unlink")));
      actions.push(h("button", { class: "btn", type: "button", onclick: () => { replacing = !replacing; render(); } }, t("replaceToken")));
      actions.push(h("button", { class: "btn danger", type: "button", onclick: () => { replacing = false; d.removeToken(); } }, t("removeToken")));
      box.append(h("div", { class: "actions" }, actions), h("div", { class: "small" }, t("lostDevice")));
    }
    return box;
  }

  function pairingBlock() {
    const d = direct;
    const p = d.pairing;
    const left = p ? Math.ceil((p.expires - d.now()) / 60000) : 0;
    if (!p) return [h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: () => d.makeCode() }, t("linkAccount"))), h("div", { class: "small" }, t("pairBefore"))];
    if (left <= 0) {
      return [h("div", { class: "error", role: "alert" }, t("codeExpired")), h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: () => d.makeCode() }, t("newCode")))];
    }
    return [
      h("div", {}, t("pairPrompt", { bot: d.bot?.username ?? "" })),
      h("div", { class: "code" }, `/pair ${showCode(p.code)}`),
      h("div", { class: "small", role: "status" }, t("codeLeft", { n: Math.min(left, PAIR_MS / 60000) })),
      h("div", { class: "small" }, t("pairBefore")),
      h("div", { class: "actions" },
        h("button", { class: "btn", type: "button", onclick: () => d.makeCode() }, t("newCode")),
        h("button", { class: "btn", type: "button", onclick: () => d.cancelPair() }, t("cancel"))),
    ];
  }

  function linkedBlock() {
    const d = direct;
    const who = d.owner.username ? `${d.owner.name} (@${d.owner.username})` : d.owner.name;
    return [
      h("div", {}, t("linkedTo", { bot: d.bot?.username ?? "", name: who })),
      h("div", { class: "small" }, [d.lastFetch ? t("stateLastFetch", { time: fmt(d.lastFetch) }) : null, t("waitingHere", { n: d.items.length })].filter(Boolean).join(" · ")),
      h("label", { class: "field" }, h("span", {}, h("input", { type: "checkbox", checked: d.prefs.autoPlace, onchange: (e) => d.setPrefs({ autoPlace: e.target.checked }) }), " ", t("autoPlace"))),
      d.full ? h("div", { class: "error", role: "status" }, t("full")) : null,
    ].filter(Boolean); // Element.append(null) would write the text "null"
  }

  function render() {
    dirty = false;
    root.replaceChildren(
      h("div", { class: "bar" }, h("strong", {}, t("settingsTitle"))),
      h("div", { class: "settings" }, modePicker(), mode === "direct" ? directPanel() : mode === "host" ? hostPanel() : null));
  }

  const onChange = () => {
    // Never rebuild under a field the user is typing in or a select they have open.
    const tag = document.activeElement?.tagName;
    if (tag === "SELECT" || tag === "INPUT" && document.activeElement.type === "text") { dirty = true; return; }
    render();
  };
  host.onChange(onChange);
  direct.onChange(onChange);
  document.addEventListener("focusout", () => { if (dirty) setTimeout(() => { if (dirty) render(); }, 0); });
  const tick = setInterval(() => { if (mode === "direct" && direct.pairing && !dirty) onChange(); }, 15000); // the minutes left on the code
  render();
  /** The frame is going away: stop the timers and release the poller lease. Safe to call twice. */
  return {
    close: async () => {
      clearInterval(tick);
      await Promise.allSettled([host.dispose(), direct.dispose()]);
    },
  };
}
