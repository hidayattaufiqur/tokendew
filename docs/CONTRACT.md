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
- Never emit message text, prompts or command lines. Titles only, as written, minus anything that looks like a password or key.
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
  "hosts": { "laptop": { "ok": true, "note": null, "seenAt": "ISO", "load": null | { /* see Machine load */ } },
             "vps":    { "ok": true, "note": null, "seenAt": "ISO", "name": "pandabox", "load": null | { } } },
  "settings": { "vpsTarget": "me@pandabox" | "", "hideTitles": false, "panelPinned": false,
                "notifyAt": 80, "startWithWindows": false,
                "phoneUrl": "https://pandabox.tailnet.ts.net:8446" | "" } }
```
Activity meaning: `waiting` = needs the user (approval or question), `idle` = turn finished under 10 min
ago, `sleeping` = quiet longer than that. The state is pushed on every change and at least every 5 s.

## Machine load
How busy each machine is, sampled every 2 s. The same shape for every host:
```jsonc
"load": { "at": "ISO",                                   // when the newest sample came in
          "cpu": 23.4 | null,                            // percent of all cores since the sample before; null in the first one
          "cores": 4,
          "memory": { "used": 3634000000, "total": 8265000000 },    // bytes; used = what programs cannot get any more
          "swap": { "used": 1500000000, "total": 2147000000 } | null, // null = the machine has none, or it is Windows
          "disk": { "used": 91921690624, "total": 159356207104 },   // the system disk; total = what a user can fill, as df counts
          "uptimeSeconds": 188168,
          "cpuHistory": [ 12, null, 31 ] }               // always 60 numbers, oldest first: average percent per 10 s over the last
                                                         // 10 minutes, null where nothing was measured
```
- `load` is null when the newest sample is older than 15 s or there never was one: never a frozen number that looks live.
- Laptop: `GetSystemTimes`, `GlobalMemoryStatusEx`, `DriveInfo` of the Windows drive. Ordinary calls, no admin rights, no process list.
- VPS: `/proc/stat`, `/proc/meminfo`, `/proc/uptime` and `statvfs("/")`, read by the collector. No process names or command lines.
- Samples are kept in memory per host id (`Readings.Loads`), never on disk, and are not part of the laptop report: a new sample alone
  never makes the big report go out.

## Web -> host
`{type:"ready"}`, `{type:"openFarm"}`, `{type:"openPanel"}`, `{type:"hide"}`, `{type:"drag"}` (start window move),
`{type:"setSettings", settings:{...partial}}`, `{type:"refresh"}`.

Opened from a file, pages load `../shared/demo-state.js`, which defines
`window.DEMO_STATE`, so they can be screenshotted in a plain browser. Query `?hour=21` forces the farm's time.
The host serves `web/` at `https://tokendew.app.local/`. CSP: `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:`.

## VPS collector (stdout, one JSON object per line)
The host runs the ordinary "ssh host python3 - < script" form:
`C:\Windows\System32\OpenSSH\ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 <target> python3 -u -`,
writes the script to stdin and closes stdin. No inline code, no exec. The script loops until stdout breaks; it writes a line
every 2 s, so nothing is left on the VPS a few seconds after the connection ends.
```jsonc
{ "type":"snapshot", "at": 1798484565.1,
  "failing": [ "9router" ],   // sources unreadable right now, in EVERY line: a state, not an event. The others go on
  "agents":[ /* contract agents, host "vps", times in epoch seconds: since, lastActiveAt */ ],
  "load": { "cpu": 23.4 | null, "cores": 4, "memory": [used, total], "swap": [used, total] | null, "disk": [used, total],
            "uptimeSeconds": 188168 } | null,   // in EVERY line, bytes; null = not readable now, then "load" is in failing
  "crew": [ { "name": "Igris", "tokens": [ [bucketEpochSeconds, tokens], ... ] | null } ],   // default profile first, last 26 h in
                                                  // 15-minute buckets, whole totals in every snapshot; null = not readable now
  "commandcode": {
    "quota": { "generatedAt": 1798477213, "plan": "GOAT",          // null when the file is missing or not ok
               "windows": [ { "id": "five_hour"|"seven_day"|"month", "used": 0.07, "total": 14, "resetsAt": 1798488024 } ] },
    "requests": [ [epochSeconds, costUsd, tokens], ... ] } }  // first line: last 35 days; later lines: only new rows
{ "type":"heartbeat", "at": ..., "failing": [], "load": { } }   // every 2 s when nothing else changed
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

## Phone page (optional)
A small server on the VPS shows the same two pages to your phone. It listens on 127.0.0.1 only; `tailscale serve` puts it on your
own tailnet with HTTPS. It is never reachable from the internet.

```mermaid
flowchart LR
  L["Tokendew on the laptop"] -->|"laptop report, POST /api/laptop"| S["Tokendew.Server on the VPS"]
  C["vps_collector.py, started by the server"] --> S
  S -->|"state JSON, GET /api/events"| P["Phone browser"]
```

- **One state builder.** `src/Tokendew.Core` (net10.0) holds State, VpsLine, VpsCollector and the report; the tray app and the server both use it.
- **The server collects the VPS part itself** (same script, run as a local child process), so Hermes and Command Code stay live while
  the laptop sleeps. The laptop part is the last report, kept on disk so a restart does not lose it.
- **Laptop report**: Claude and Gemini limits, daily usage, laptop agents and laptop OpenCode requests, plus `timeZone` (IANA name), `notifyAt` and `hideTitles`.
  Task titles are in it unless `hideTitles` is on (then null). **The server never writes them to disk**: they can name clients, so
  after a server restart they come back with the next report. Sent when something changed, at most every
  5 s and at least every 30 s, only while a phone page address is set in `settings.json` / the panel's settings (`phoneUrl`, default "").
- **No report for 90 s** = laptop asleep: `hosts.laptop.ok` false with a note, its agents sleep, its limits keep their last
  reading and turn stale by age. Before the first report ever, the laptop part is unknown (null), never 0.
- **Requests the server answers**: `GET /` (redirects to `panel/index.html`), the files of `web/`, `GET /api/events` (Server-Sent Events, gzip when the browser accepts it, each `data:` line is one state JSON as above,
  first one at once, then on change and at least every 5 s), `POST /api/laptop`, `POST /api/laptop/load`. Everything else is 404.
- **Laptop load**: the newest sample goes to `POST /api/laptop/load` every 2 s as a small JSON of its own (the fields of `load` without
  `at` and `cpuHistory`; the server stamps the time and keeps the history), at most 4 KB, with the same header and checks as the report. The
  server collects its own load through `vps_collector.py`. A load that cannot be delivered is dropped, never queued, and logged once.
- **Safety**: Host must be localhost, 127.0.0.1 or end in `.ts.net` (stops DNS rebinding); `POST` needs `Content-Type: application/json` and the
  header `X-Tokendew: laptop` (other sites cannot send it without a CORS preflight, which is never granted) and a body of at most 4 MB, measured after unpacking (the laptop sends it with `Content-Encoding: gzip`); the page's CSP is also sent as a header.
- **Bridge modes** (`Bridge.mode`): `app` inside WebView2, `live` when served over http(s), `demo` from a file. In `live` mode the pages only
  read (`data-mode` on `<html>` carries the mode for the CSS, `Bridge.watchLink` tells whether the stream is open): openFarm/openPanel navigate, refresh reconnects, settings, pin and hide are not shown. The event stream closes while the page is hidden.
