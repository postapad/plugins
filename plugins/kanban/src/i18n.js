// Plugin UI strings, English and Korean. Anything else falls back to English.

const EN = {
  open: "Open", done: "Done", other: "Other", none: "(none)",
  board: "Board", newBoard: "New board", settings: "Board settings", refresh: "Refresh",
  addCard: "Add a card", addPlaceholder: "New card", moveTo: "Move to…", moveMenu: "Move card to",
  cardMenu: "Card actions", collapse: "Collapse column", expand: "Expand column", empty: "No cards",
  loading: "Loading…", loadFailed: "Could not read your notes.", cards: "{n} cards",
  refreshed: "Note changed, board refreshed", readOnly: "This note is read-only",
  failed: "Could not move the card", toOther: "Drop on one of the board's columns",
  noInbox: "Pick an inbox note in the board settings",
  name: "Name", query: "Search filter", queryHint: "Words, label:todo, topic:work, group:…, is:pinned, -word",
  mode: "Cards are", modeLabels: "Lines with labels", modeCheckbox: "Checkbox lines", modeKey: "Notes",
  noteKey: "Note key", noteKeyHint: "color, shape, pinned, archived, topics, start, due, or a name of your own",
  inbox: "Inbox note for new cards", noInboxChoice: "(none)", columns: "Columns", label: "Label",
  value: "Value", title: "Title", resolves: "Resolves the label", addColumn: "Add column",
  remove: "Remove", close: "Close", deleteBoard: "Delete board", up: "Up", down: "Down",
  keyHelp: "Arrows move between cards. Ctrl+Shift+←/→ moves a card to the next column, Ctrl+Shift+↑/↓ reorders. Enter opens the note. M opens the move menu.",
  dueOn: "due {d}", newName: "Board {n}", movedTo: "Moved to {c}", save: "Save", column: "Column",
};
const KO = {
  open: "진행 전", done: "완료", other: "기타", none: "(없음)",
  board: "보드", newBoard: "새 보드", settings: "보드 설정", refresh: "새로 고침",
  addCard: "카드 추가", addPlaceholder: "새 카드", moveTo: "이동…", moveMenu: "카드를 옮길 곳",
  cardMenu: "카드 메뉴", collapse: "열 접기", expand: "열 펼치기", empty: "카드가 없습니다",
  loading: "불러오는 중…", loadFailed: "노트를 읽지 못했습니다.", cards: "카드 {n}개",
  refreshed: "노트가 바뀌어 보드를 새로 고쳤습니다", readOnly: "이 노트는 읽기 전용입니다",
  failed: "카드를 옮기지 못했습니다", toOther: "보드의 열 위에 놓아 주세요",
  noInbox: "보드 설정에서 새 카드를 담을 노트를 고르세요",
  name: "이름", query: "검색 조건", queryHint: "단어, label:todo, topic:work, group:…, is:pinned, -단어",
  mode: "카드 종류", modeLabels: "라벨이 붙은 줄", modeCheckbox: "체크박스 줄", modeKey: "노트",
  noteKey: "노트 속성", noteKeyHint: "color, shape, pinned, archived, topics, start, due 또는 직접 정한 이름",
  inbox: "새 카드를 담을 노트", noInboxChoice: "(없음)", columns: "열", label: "라벨",
  value: "값", title: "제목", resolves: "라벨을 완료 처리",
  addColumn: "열 추가", remove: "삭제", close: "닫기", deleteBoard: "보드 삭제", up: "위로", down: "아래로",
  keyHelp: "화살표로 카드 사이를 이동합니다. Ctrl+Shift+←/→ 는 카드를 옆 열로, Ctrl+Shift+↑/↓ 는 순서를 바꿉니다. Enter 는 노트를 엽니다. M 은 이동 메뉴를 엽니다.",
  dueOn: "마감 {d}", newName: "보드 {n}", movedTo: "{c}(으)로 옮김", save: "저장", column: "열",
};

export function makeT(locale) {
  const dict = String(locale ?? "").toLowerCase().startsWith("ko") ? KO : EN;
  return (key, vars) => {
    let s = dict[key] ?? EN[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}
