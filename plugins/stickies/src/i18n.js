const STRINGS = {
  en: {
    pinned: "Pinned",
    all: "All notes",
    group: "Group: {0}",
    topic: "Topic: {0}",
    filter: "Show",
    untitled: "Untitled",
    loading: "Loading your notes…",
    emptyPinned: "No pinned notes yet. Pin a note in Postapad and it shows up here.",
    empty: "No notes to show here.",
    noPermission: "Postapad needs permission to read your notes before the stickies can show.",
    open: "Open note",
    pin: "Pin",
    unpin: "Unpin",
    color: "Colour",
    earlier: "Move earlier",
    later: "Move later",
    close: "Close",
    readOnly: "This note cannot be changed right now.",
    changed: "That note changed meanwhile. The wall is refreshed, try again.",
    failed: "Could not save the change.",
    colors: { yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", purple: "Purple", blue: "Blue", teal: "Teal", green: "Green", gray: "Gray" },
  },
  ko: {
    pinned: "고정한 노트",
    all: "모든 노트",
    group: "그룹: {0}",
    topic: "주제: {0}",
    filter: "보기",
    untitled: "제목 없음",
    loading: "노트를 불러오는 중…",
    emptyPinned: "고정한 노트가 아직 없어요. Postapad에서 노트를 고정하면 여기에 나타납니다.",
    empty: "보여 줄 노트가 없어요.",
    noPermission: "스티커를 보여 주려면 노트를 읽을 수 있는 권한이 필요합니다.",
    open: "노트 열기",
    pin: "고정",
    unpin: "고정 해제",
    color: "색",
    earlier: "앞으로",
    later: "뒤로",
    close: "닫기",
    readOnly: "지금은 이 노트를 바꿀 수 없어요.",
    changed: "그 사이 노트가 바뀌었어요. 새로 불러왔으니 다시 시도해 주세요.",
    failed: "변경을 저장하지 못했어요.",
    colors: { yellow: "노랑", orange: "주황", red: "빨강", pink: "분홍", purple: "보라", blue: "파랑", teal: "청록", green: "초록", gray: "회색" },
  },
};

export function makeT(locale) {
  const table = STRINGS[String(locale ?? "en").slice(0, 2)] ?? STRINGS.en;
  return (key, ...args) => {
    const v = table[key] ?? STRINGS.en[key] ?? key;
    return typeof v === "string" ? v.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")) : v;
  };
}
