// Plugin UI strings, English and Korean. Anything else falls back to English.

const EN = {
  inbox: "Inbox", settings: "Settings", fetchNow: "Fetch now", fetching: "Fetching…", lastFetch: "Last fetch {time}",
  never: "not yet", empty: "Nothing waiting in your inbox.", notPaired: "Not paired yet. Open the settings to connect your bot host.",
  revoked: "This device was removed at the host. Unpair, then pair again.",
  received: "Received {time}", unreadable: "This message could not be opened ({code}).",
  discard: "Discard", place: "Place", takeOver: "Take over", beingPlaced: "Being placed on {name}",
  holder: "another device",
  newNote: "New note (no group)", newNoteTitled: "New note titled “{title}”", newNoteIn: "New note in group…",
  newNoteInGroup: "New note in group {group}", newNoteInTitled: "New note “{title}” in group {group}",
  addToNote: "Add to note…", addTo: "Add to “{title}”", createGroup: "Create group {group} and the note in it",
  createGroupConfirm: "Creates the group {group} (the app asks you to confirm).",
  pickGroup: "Group", pickNote: "Note", choose: "Choose…", noGroups: "No groups yet",
  noteIn: "{title} ({group})", archivedMark: "{title} (archived)",
  reasonambiguous: "Several notes have this title.", reasonsimilar: "No exact match; similar notes exist.",
  reasonarchived: "The note is archived.", reasonmissing: "No note with this name.",
  reasonmissinggroup: "This group does not exist.", reasonsimilargroup: "A group with a similar name exists.",
  reasonreplyunknown: "The note this reply belongs to was not found.", reasonnone: "No target was given.",
  showMore: "Show all", showLess: "Show less",
  settingsTitle: "Telegram inbox", hostUrl: "Host address", hostHint: "An https address, or localhost over http. It must be one of the addresses the plugin may reach.",
  deviceName: "Device name", pair: "Pair", pairing: "Pairing…", sendPair: "Send this to your bot in Telegram:",
  waitingPair: "Waiting for the bot…", cancel: "Cancel", pairedWith: "Paired with {name}", pairedDevice: "Device “{device}”",
  unpair: "Unpair", unpairHere: "Remove here anyway", autoPlace: "Place messages with a clear target automatically",
  interval: "Check every", minutes: "{n} min", close: "Close", back: "Back to inbox", save: "Save",
  errorigindeclined: "You did not allow this address.", errrestartneeded: "Restart Postapad so the allowed address becomes active, then press Pair again. If you already did, the host is not reachable.",
  currentHost: "Allowed host: {origin}", noHost: "No host chosen yet.",
  errbadorigin: "Enter an https address, or localhost over http.", erroriginnotgranted: "This address is not one the plugin may reach. Change the allowed address in the plugin's network settings.",
  errunpairfailed: "The host could not be reached. Try again, or remove the pairing here only.",
  errpairingexpired: "The code expired. Pair again.", errtoomanydevices: "This account already has 10 devices. Remove one with /unpair.",
  errnotfound: "That note or group no longer exists.", errdeclined: "You declined the new group.",
  errreadonly: "This note is read-only.", errfailed: "Something went wrong. Try again.",
  errpicknote: "Pick a note first.", errpickgroup: "Pick a group first.", errunavailable: "The host is not reachable right now.",
  errpermission: "The plugin does not have the permission for this.", errratelimited: "Too many requests. Waiting before the next try.",
  fetchFailed: "Could not reach the host ({code}). Trying again later.",
  placed: "Placed", discarded: "Discarded",
};
const KO = {
  inbox: "받은 편지함", settings: "설정", fetchNow: "지금 가져오기", fetching: "가져오는 중…", lastFetch: "마지막 확인 {time}",
  never: "아직 없음", empty: "받은 편지함이 비어 있습니다.", notPaired: "아직 연결되지 않았습니다. 설정에서 봇 호스트를 연결하세요.",
  revoked: "이 기기는 호스트에서 삭제되었습니다. 연결을 해제한 뒤 다시 연결하세요.",
  received: "받은 시각 {time}", unreadable: "이 메시지를 열 수 없습니다 ({code}).",
  discard: "버리기", place: "넣기", takeOver: "가져오기", beingPlaced: "{name}에서 처리 중",
  holder: "다른 기기",
  newNote: "새 노트 (그룹 없음)", newNoteTitled: "“{title}” 제목의 새 노트", newNoteIn: "그룹을 골라 새 노트…",
  newNoteInGroup: "{group} 그룹에 새 노트", newNoteInTitled: "{group} 그룹에 “{title}” 새 노트",
  addToNote: "노트를 골라 추가…", addTo: "“{title}”에 추가", createGroup: "{group} 그룹을 만들고 그 안에 새 노트",
  createGroupConfirm: "{group} 그룹을 만듭니다 (앱이 확인을 요청합니다).",
  pickGroup: "그룹", pickNote: "노트", choose: "고르기…", noGroups: "그룹이 없습니다",
  noteIn: "{title} ({group})", archivedMark: "{title} (보관됨)",
  reasonambiguous: "같은 제목의 노트가 여러 개 있습니다.", reasonsimilar: "정확히 같은 노트는 없고 비슷한 노트가 있습니다.",
  reasonarchived: "노트가 보관되어 있습니다.", reasonmissing: "이 이름의 노트가 없습니다.",
  reasonmissinggroup: "이 그룹이 없습니다.", reasonsimilargroup: "비슷한 이름의 그룹이 있습니다.",
  reasonreplyunknown: "이 답장이 속한 노트를 찾지 못했습니다.", reasonnone: "대상이 지정되지 않았습니다.",
  showMore: "전체 보기", showLess: "줄이기",
  settingsTitle: "텔레그램 받은 편지함", hostUrl: "호스트 주소", hostHint: "https 주소, 또는 http 로 연결하는 localhost. 플러그인이 접속할 수 있도록 허용된 주소여야 합니다.",
  deviceName: "기기 이름", pair: "연결", pairing: "연결하는 중…", sendPair: "텔레그램에서 봇에게 이렇게 보내세요:",
  waitingPair: "봇의 응답을 기다리는 중…", cancel: "취소", pairedWith: "{name} 계정과 연결됨", pairedDevice: "기기 “{device}”",
  unpair: "연결 해제", unpairHere: "여기서만 제거", autoPlace: "대상이 분명한 메시지는 자동으로 넣기",
  interval: "확인 주기", minutes: "{n}분", close: "닫기", back: "받은 편지함으로", save: "저장",
  errorigindeclined: "이 주소를 허용하지 않았습니다.", errrestartneeded: "허용한 주소는 Postapad를 다시 시작해야 쓸 수 있습니다. 다시 시작한 뒤 연결을 다시 누르세요. 이미 그랬다면 호스트에 닿지 않는 것입니다.",
  currentHost: "허용된 호스트: {origin}", noHost: "아직 고른 호스트가 없습니다.",
  errbadorigin: "https 주소 또는 http 로 연결하는 localhost 를 입력하세요.", erroriginnotgranted: "플러그인이 접속할 수 있는 주소가 아닙니다. 플러그인의 네트워크 설정에서 허용 주소를 바꾸세요.",
  errunpairfailed: "호스트에 연결할 수 없습니다. 다시 시도하거나 이 기기에서만 연결을 제거하세요.",
  errpairingexpired: "코드가 만료되었습니다. 다시 연결하세요.", errtoomanydevices: "이 계정에는 이미 기기가 10대 있습니다. /unpair 로 하나를 지우세요.",
  errnotfound: "그 노트나 그룹이 더 이상 없습니다.", errdeclined: "새 그룹을 만들지 않았습니다.",
  errreadonly: "이 노트는 읽기 전용입니다.", errfailed: "문제가 생겼습니다. 다시 시도하세요.",
  errpicknote: "먼저 노트를 고르세요.", errpickgroup: "먼저 그룹을 고르세요.", errunavailable: "지금은 호스트에 연결할 수 없습니다.",
  errpermission: "이 작업에 필요한 권한이 없습니다.", errratelimited: "요청이 너무 많습니다. 잠시 기다립니다.",
  fetchFailed: "호스트에 연결하지 못했습니다 ({code}). 나중에 다시 시도합니다.",
  placed: "넣었습니다", discarded: "버렸습니다",
};

export function makeT(locale) {
  const dict = String(locale ?? "").toLowerCase().startsWith("ko") ? KO : EN;
  return (key, vars) => {
    let s = dict[key] ?? EN[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

/** The message for an error code of the host, the plugin API or this plugin. */
export function errorText(t, code) {
  const key = "err" + String(code).replace(/[^a-z]/gi, "").toLowerCase();
  const text = t(key);
  return text === key ? t("errfailed") : text;
}

export { EN, KO };
