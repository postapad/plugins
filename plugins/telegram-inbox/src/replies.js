// The bot's reply strings (contract section 12, plus `unpair-direct` of section 17.7), one table for the plugin.

const EN = {
  saved: "Saved to your inbox.",
  "saved-target": "Saved. It will go to:",
  "saved-notice-missing-target": "Saved to your inbox. No note was named after /add.",
  "saved-notice-bad-group": "Saved to your inbox. The group name could not be read.",
  empty: "Nothing to save. Write the text on the lines after the command.",
  "not-text": "Only text messages can be saved for now.",
  "queue-full": "Your inbox is full. Open Postapad to sort it, then send again.",
  "pair-ok": "Paired with “{device}”.",
  "pair-bad-code": "That code does not work. Make a new one in Postapad.",
  "pair-rate-limited": "Too many wrong codes. Try again in an hour.",
  "pair-not-allowed": "This bot does not accept new users.",
  "pair-limit-direct": "Make a new code in Postapad and send it again.",
  unpaired: "Removed.",
  help: "Short usage: /add, /new, /pair, /unpair",
  "unpair-direct": "This bot is linked to one Postapad app. Unlink it in the Telegram inbox settings there.",
};
const KO = {
  saved: "받은 편지함에 저장했습니다.",
  "saved-target": "저장했습니다. 이곳에 넣습니다:",
  "saved-notice-missing-target": "받은 편지함에 저장했습니다. /add 뒤에 노트 이름이 없습니다.",
  "saved-notice-bad-group": "받은 편지함에 저장했습니다. 그룹 이름을 읽을 수 없습니다.",
  empty: "저장할 내용이 없습니다. 명령 다음 줄에 내용을 쓰세요.",
  "not-text": "지금은 텍스트 메시지만 저장할 수 있습니다.",
  "queue-full": "받은 편지함이 가득 찼습니다. Postapad에서 정리한 다음 다시 보내세요.",
  "pair-ok": "“{device}”와 연결했습니다.",
  "pair-bad-code": "이 코드는 쓸 수 없습니다. Postapad에서 새 코드를 만드세요.",
  "pair-rate-limited": "잘못된 코드가 너무 많습니다. 한 시간 뒤에 다시 하세요.",
  "pair-not-allowed": "이 봇은 새 사용자를 받지 않습니다.",
  "pair-limit-direct": "Postapad에서 새 코드를 만들어 다시 보내세요.",
  unpaired: "연결을 해제했습니다.",
  help: "사용법: /add, /new, /pair, /unpair",
  "unpair-direct": "이 봇은 Postapad 앱 하나와 연결되어 있습니다. 그 앱의 텔레그램 받은 편지함 설정에서 연결을 해제하세요.",
};

/** The language of a reply: Korean for a Korean sender, otherwise the app's UI language (Korean or English). */
export function replyLanguage(languageCode, uiLocale) {
  const primary = (x) => String(x ?? "").toLowerCase().split(/[-_]/)[0];
  if (primary(languageCode) === "ko") return "ko";
  return primary(uiLocale) === "ko" ? "ko" : "en";
}

export function replyText(key, lang, vars = {}) {
  let s = (lang === "ko" ? KO : EN)[key] ?? EN[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export { EN as REPLIES_EN, KO as REPLIES_KO };
