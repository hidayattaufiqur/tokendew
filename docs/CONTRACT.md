# Tokendew: shared contract

Tokendew is a Windows tray app. C# (.NET 10, WinForms, WebView2) collects data and pushes one JSON
state to two web views: the **panel** (limits) and the **farm** (live pixel-art scene of every agent).

```mermaid
flowchart LR
  T["~/.t3/caches/*.json<br/>Claude + Gemini limits"] --> H
  D["~/.t3/userdata/statev2.sqlite<br/>live T3 runs"] --> H
  U["~/.t3/userdata/usage-summary-cache-v1.json<br/>daily tokens"] --> H
  O["laptop opencode.db<br/>Command Code requests"] --> H
  V["VPS collector over ssh (Tailscale)<br/>Hermes, OpenCode, 9router"] --> H
  H["C# host: merge"] -->|state JSON| P["panel"]
  H -->|state JSON| F["farm"]
```

## Hard rules
- Never read a credential: no `~/.secrets`, no `auth.json`, `.env`, `.credentials.json`, `*.key`, no
  `apiKey`/`token`/`value`/`credential` column, no 9router `apiKeys` / `providerConnections.data` /
  `usageHistory.apiKey`, no `usageDaily` (its keys embed an API key).
- Never emit message text, prompts, command lines, file paths or e-mail addresses. Titles only.
- All databases are opened read-only (`mode=ro`), never `immutable=1`. No writes, no installs, no service changes on the VPS.
- No made-up numbers: unknown is `null` plus a `note`, and an estimate says `estimated: true`.
- Plain, honest binary: no packer, single-file bundle, obfuscation, self-extraction, hidden PowerShell,
  admin rights, Defender exclusion or downloads at run time.

## State (host -> web, `chrome.webview` message)
```jsonc
{ "type": "state",
  "now": "2026-12-28T19:10:00.000Z",
  "limits": [ {
      "id": "claude" | "gemini" | "commandcode",
      "name": "Claude",
      "status": "ok" | "stale" | "unavailable",
      "note": null,                       // short human sentence when not ok, or about an estimate
      "checkedAt": "ISO" | null,
      "estimated": false,
      "windows": [ { "id": "five_hour", "label": "5 hours", "usedPercent": 10.0 | null,
                     "resetsAt": "ISO" | null, "durationMins": 300,
                     "usedUsd": null | 1.23, "limitUsd": null | 3.0 } ],
      "today": { "tokens": 123 | null, "costUsd": 1.2 | null, "requests": 12 | null } } ],
  "history": [ { "day": "2026-12-28", "claude": 136000000, "gemini": 0, "commandcode": 5000000 } ], // last 7 local days, tokens
  "crew": null | { "lead": "Igris", "note": null, "estimated": true, "tokens": 38150000 | null,   // Hermes profiles, today
                   "members": [ { "name": "Igris", "tokens": 28400000 | null } ] },               // busiest first
  "agents": [ {
      "id": "stable unique string", "host": "laptop" | "vps",
      "harness": "claude" | "opencode" | "antigravity" | "hermes" | "other",
      "name": "Claude" , "title": "task title" | null, "model": "claude-opus-5-6" | null,
      "activity": "thinking" | "coding" | "running" | "reading" | "searching" | "writing" | "delegating"
                | "waiting" | "error" | "idle" | "sleeping",
      "since": "ISO" | null, "lastActiveAt": "ISO" | null } ],
  "hosts": { "laptop": { "ok": true, "note": null, "seenAt": "ISO" },
             "vps":    { "ok": true, "note": null, "seenAt": "ISO", "name": "pandabox" } },
  "settings": { "vpsTarget": "me@pandabox" | "", "hideTitles": false, "panelPinned": false,
                "notifyAt": 80, "startWithWindows": false } }
```
Activity meaning: `waiting` = needs the user (approval or question), `idle` = turn finished under 10 min
ago, `sleeping` = quiet longer than that. The state is pushed on every change and at least every 5 s.

## Web -> host
`{type:"ready"}`, `{type:"openFarm"}`, `{type:"openPanel"}`, `{type:"hide"}`, `{type:"drag"}` (start window move),
`{type:"setSettings", settings:{...partial}}`, `{type:"refresh"}`.

Outside WebView2 (`window.chrome?.webview` missing) pages load `../shared/demo-state.js`, which defines
`window.DEMO_STATE`, so they can be screenshotted in a plain browser. Query `?hour=21` forces the farm's time.
The host serves `web/` at `https://tokendew.app.local/`. CSP: `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:`.

## VPS collector (stdout, one JSON object per line)
The host runs the ordinary "ssh host python3 - < script" form:
`C:\Windows\System32\OpenSSH\ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 <target> python3 -u -`,
writes the script to stdin and closes stdin. No inline code, no exec. The script loops until stdout breaks; it writes at least
every 10 s, so nothing is left on the VPS about 10 s after the connection ends.
```jsonc
{ "type":"snapshot", "at": 1798484565.1,
  "failing": [ "9router" ],   // sources unreadable right now, in EVERY line: a state, not an event. The others go on
  "agents":[ /* contract agents, host "vps", times in epoch seconds: since, lastActiveAt */ ],
  "crew": [ { "name": "Igris", "tokens": [ [bucketEpochSeconds, tokens], ... ] | null } ],   // default profile first, last 26 h in
                                                  // 15-minute buckets, whole totals in every snapshot; null = not readable now
  "commandcode": {
    "quota": { "generatedAt": 1798477213, "plan": "GOAT",          // null when the file is missing or not ok
               "windows": [ { "id": "five_hour"|"seven_day"|"month", "used": 0.07, "total": 14, "resetsAt": 1798488024 } ] },
    "requests": [ [epochSeconds, costUsd, tokens], ... ] } }  // first line: last 35 days; later lines: only new rows
{ "type":"heartbeat", "at": ..., "failing": [] }   // every 10 s when nothing changed
```

## Honest unknowns
- VPS never reached since start: Command Code today, history and usedUsd are null ("VPS not reached yet"), never laptop-only totals.
- A window that reset after the last moment the VPS data was complete: usedPercent, usedUsd and resetsAt are null, never 0.
- A failing local source: its agents turn idle, then sleeping, by age after about 30 s of grace.
- T3's and OpenCode's databases are opened, read and closed per change (change = size/mtime of db and -wal), never held open:
  T3 Code needs exclusive access for its own maintenance.

## Hermes crew
- Name = the first `You are <name>,` line of the profile's `SOUL.md`; only that word leaves the VPS. Without one, or when another profile already has it: "Hermes" or the profile's name.
- Tokens = input + output + cache read + cache write of every model call in each profile's `session_model_usage`, on any provider.
  Hermes stores totals per chat, not per call: a total first seen on connecting is spread evenly over the times of that chat's
  answers, so `estimated` is always true. Growth seen while connected is counted at the time it happens.
- Most of these calls go through 9router to Command Code and are in that number too, so the two are never added up.

## Command Code windows
Anchor = the newer good one of two files with the official figure in `<hermes home>/cache/quota/`: `live.json` and `latest.json`
(`generated_at`, `commandcode.ok`, `.plan`, `.quotas{"Session (5h)","Weekly","Credits"}{used,total,resetAt}`; USD; `Credits` =
monthly). Something on the VPS has to write them, for example a cron job that asks your 9router; Tokendew only reads them.

Live value = anchor `used` + cost of requests after `generated_at` (9router + VPS OpenCode + laptop OpenCode, provider
`commandcode`). When `resetAt` has passed: 5 h and weekly windows reopen on the first request after it and reset exactly
5 h / 7 days after that request (chain if several elapsed; no request yet = 0 used, `resetsAt: null`); the monthly window
restarts at `resetAt` and moves one calendar month. Totals always come from the snapshot, never from code.
Summed request costs run about 20 % under the official figure, so `estimated: true` whenever anything was added to the
anchor. `checkedAt` = `generated_at`. Older than 9 h = `stale` with a note. No snapshot at all: `usedPercent: null`,
`limitUsd: null`, `usedUsd` from history, `status: "unavailable"` and a note.
