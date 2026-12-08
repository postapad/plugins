# OpenTimestamps anchor

Optional plugin. It is not bundled with Postapad and does nothing unless you install it. It stamps the head of the history ledger (the tamper-evident chain over your note revisions) with public [OpenTimestamps](https://opentimestamps.org) calendar servers, so you can later show that the chain existed at a point in time.

Permissions: `ledger.head` (read the head, record an anchor), `net` (only the calendar origins listed below), `storage` (records and settings).

## What it does

- **Stamp now** reads the ledger head and POSTs its SHA-256 hash (32 bytes, never note text) to each configured calendar. It is the only action that sends anything. There are no timers and no background requests; opening the view only reads local data.
- It combines the calendars' answers into one pending `.ots` proof, keeps it in the plugin's data together with an anchor record (sequence number, hash, calendars, time), and also leaves a copy with the app's ledger anchor bookkeeping when the proof is small enough.
- **Upgrade** (per record, or "Check for completed proofs") asks the calendars whether the pending proof has been completed. Calendars batch hashes into a Bitcoin transaction, so this usually takes several hours. When a calendar has the completed proof, it replaces the pending part.
- **Export**: File > Export to > OpenTimestamps proofs saves one `.ots` file per record. Verify it with an external OpenTimestamps tool (for example the `ots` command line client or the opentimestamps.org web page): the file contains the hash it commits to; you check that the ledger head you hold has that hash.

## What it does not do

It does **not** verify anything against Bitcoin. Checking a completed proof needs Bitcoin block headers (a full or pruned node, or a trusted explorer), which a sandboxed plugin has no business holding. A record that shows "has a Bitcoin claim" only means the file contains such an attestation; it has not been checked. Do not treat the status line as verification.

## Calendars

Defaults, declared in the manifest `net` list:

- `https://alice.btc.calendar.opentimestamps.org`
- `https://bob.btc.calendar.opentimestamps.org`
- `https://finney.calendar.eternitywall.com`

The calendar list in the view is a setting (one address per line, saved in plugin data). The host only allows the origins in the manifest, so the setting can only choose among them; to use another calendar, change `net` in the manifest (the user is asked again, and the app needs a reload for new origins). Calendar servers see your IP address and the hash, nothing else. Anyone watching a calendar learns that some hash was stamped at that time.

## Calendar protocol (as implemented)

From the public OpenTimestamps documentation and reference client, written down here because no live server was available while building:

1. `POST <calendar>/digest` with the raw 32-byte SHA-256 digest as the body and `Accept: application/vnd.opentimestamps.v1`. A 200 response body is a serialized timestamp (no file header): operations from the digest (typically append a nonce, SHA-256) ending in a pending attestation (tag `83dfe30d2ef90c8e`, payload: the calendar address).
2. The `.ots` file is the magic header (`00 'OpenTimestamps' 00 00 'Proof' 00 bf89e2e884e89294`), version `01`, the file-hash operation `08` (SHA-256) with the digest, then the timestamp. Several calendar answers become sibling branches (`ff` fork markers).
3. Upgrade: for each pending attestation the plugin applies the operations on the path to it, giving the calendar's commitment, and sends `GET <calendar>/timestamp/<commitment as lower-case hex>`. 200 with a timestamp (usually ending in a Bitcoin attestation, tag `0588960d73d71901`, payload: block height) replaces the pending leaf; 404 means not ready yet.

Unverified, check before relying on it:

- Exact request headers (`Content-Type` of the POST, whether a `User-Agent` is required) and the response `Content-Type`.
- Calendar rate limits and size limits; whether the public servers still use exactly these hosts (the two `opentimestamps.org` hosts and `finney.calendar.eternitywall.com` are the ones the reference client lists as defaults).
- That a pending proof produced here is accepted by every external verifier version; the encoding follows the format documents but has only been tested against synthetic data.
- The behaviour of calendars for a hash they already know (assumed to answer 200 again).
- Only SHA-256, append, prepend, reverse and hexlify operations are understood while upgrading; a proof using others is refused with an error rather than guessed.

## Layout

```
src/ots.js       pure: SHA-256, timestamp parse/serialize, .ots file, calendar requests, stamp and upgrade logic
src/service.js   records, settings, stamp / upgrade / export over the RPC client
src/main.js      view and exporter entry point
src/i18n.js      en and ko strings
test/            unit tests for the request and serialization logic (npm test -- plugins/ots-anchor)
```

## 한국어

선택형 플러그인입니다. 기본으로 포함되지 않으며 설치하지 않으면 아무 일도 하지 않습니다. 기록 원장(노트 수정 이력을 잇는 변조 방지 체인)의 머리 해시를 공개 OpenTimestamps 캘린더에 찍어, 나중에 그 시점에 체인이 있었음을 보일 수 있게 합니다.

- **지금 찍기**를 누를 때만 32바이트 해시(노트 내용 아님)를 캘린더에 보냅니다. 타이머나 백그라운드 요청은 없습니다.
- 대기 중인 `.ots` 증명을 플러그인 데이터에 기록(해시, 캘린더, 시각)과 함께 보관합니다. **업그레이드**로 완성된 증명을 나중에 받아 올 수 있고(보통 몇 시간), 파일 > 내보내기 > OpenTimestamps 증명으로 `.ots` 파일을 저장해 외부 OpenTimestamps 도구로 검증합니다.
- 이 플러그인은 비트코인 검증을 하지 **않습니다**. "비트코인 기록 주장이 있음"은 파일에 그런 항목이 있다는 뜻일 뿐 검증된 것이 아닙니다.
- 캘린더 주소는 설정에서 고르지만 매니페스트의 `net` 목록에 있는 주소만 쓸 수 있습니다. 위 "Unverified" 항목은 실제 서버로 확인되지 않은 부분입니다.
