window.DEMO_STATE = {
 "type": "state",
 "now": "2026-12-28T19:10:00.000Z",
 "limits": [
  {
   "id": "claude",
   "name": "Claude",
   "status": "ok",
   "note": null,
   "checkedAt": "2026-12-28T19:07:00.000Z",
   "estimated": false,
   "windows": [
    {
     "id": "five_hour",
     "label": "5 hours",
     "usedPercent": 10,
     "resetsAt": "2026-12-28T20:30:00.000Z",
     "durationMins": 300,
     "usedUsd": null,
     "limitUsd": null
    },
    {
     "id": "seven_day",
     "label": "Weekly",
     "usedPercent": 47,
     "resetsAt": "2026-12-29T09:00:00.000Z",
     "durationMins": 10080,
     "usedUsd": null,
     "limitUsd": null
    }
   ],
   "today": {
    "tokens": 136675446,
    "costUsd": 74.95,
    "requests": 648
   }
  },
  {
   "id": "gemini",
   "name": "Gemini",
   "status": "ok",
   "note": null,
   "checkedAt": "2026-12-28T19:07:00.000Z",
   "estimated": false,
   "windows": [
    {
     "id": "gemini-weekly",
     "label": "Weekly",
     "usedPercent": 0,
     "resetsAt": "2027-01-04T19:06:00.000Z",
     "durationMins": 10080,
     "usedUsd": null,
     "limitUsd": null
    }
   ],
   "today": {
    "tokens": 0,
    "costUsd": 0,
    "requests": 0
   }
  },
  {
   "id": "commandcode",
   "name": "Command Code",
   "status": "ok",
   "note": "Official at 00:00, plus live spend since",
   "checkedAt": "2026-12-28T19:09:00.000Z",
   "estimated": true,
   "windows": [
    {
     "id": "five_hour",
     "label": "5 hours",
     "usedPercent": 1.2,
     "resetsAt": "2026-12-28T20:00:24.000Z",
     "durationMins": 300,
     "usedUsd": 0.16,
     "limitUsd": 14
    },
    {
     "id": "seven_day",
     "label": "Weekly",
     "usedPercent": 84.5,
     "resetsAt": "2026-12-29T07:36:51.000Z",
     "durationMins": 10080,
     "usedUsd": 29.56,
     "limitUsd": 35
    },
    {
     "id": "month",
     "label": "Monthly",
     "usedPercent": 42.2,
     "resetsAt": "2027-01-22T04:23:30.000Z",
     "durationMins": 44640,
     "usedUsd": 29.56,
     "limitUsd": 70
    }
   ],
   "today": {
    "tokens": 41200000,
    "costUsd": 1.27,
    "requests": 897
   }
  }
 ],
 "history": [
  {
   "day": "2026-12-22",
   "claude": 40000000,
   "gemini": 2000000,
   "commandcode": 80000000
  },
  {
   "day": "2026-12-23",
   "claude": 95000000,
   "gemini": 0,
   "commandcode": 60000000
  },
  {
   "day": "2026-12-24",
   "claude": 20000000,
   "gemini": 0,
   "commandcode": 30000000
  },
  {
   "day": "2026-12-25",
   "claude": 5000000,
   "gemini": 1000000,
   "commandcode": 22000000
  },
  {
   "day": "2026-12-26",
   "claude": 60000000,
   "gemini": 0,
   "commandcode": 75000000
  },
  {
   "day": "2026-12-27",
   "claude": 110000000,
   "gemini": 3000000,
   "commandcode": 90000000
  },
  {
   "day": "2026-12-28",
   "claude": 136000000,
   "gemini": 0,
   "commandcode": 102000000
  }
 ],
 "crew": {
  "lead": "Igris",
  "note": null,
  "estimated": true,
  "tokens": 38150000,
  "members": [
   { "name": "Igris", "tokens": 28400000 },
   { "name": "Janus", "tokens": 6900000 },
   { "name": "Dossier", "tokens": 2400000 },
   { "name": "Nix", "tokens": 450000 },
   { "name": "Atlas", "tokens": 0 },
   { "name": "Pandr", "tokens": 0 }
  ]
 },
 "agents": [
  {
   "id": "t1",
   "host": "laptop",
   "harness": "claude",
   "name": "Claude",
   "title": "Token limits desktop app",
   "model": "claude-opus-5-6",
   "activity": "coding",
   "since": "2026-12-28T19:02:00.000Z",
   "lastActiveAt": "2026-12-28T19:10:00.000Z"
  },
  {
   "id": "t1s",
   "host": "laptop",
   "harness": "claude",
   "name": "Claude helper",
   "title": "Farm scene art",
   "model": "claude-opus-5-6",
   "activity": "thinking",
   "since": "2026-12-28T19:06:00.000Z",
   "lastActiveAt": "2026-12-28T19:10:00.000Z"
  },
  {
   "id": "t2",
   "host": "laptop",
   "harness": "opencode",
   "name": "OpenCode",
   "title": "Session review writer",
   "model": "deepseek-v4.1-flash",
   "activity": "running",
   "since": "2026-12-28T19:09:00.000Z",
   "lastActiveAt": "2026-12-28T19:10:00.000Z"
  },
  {
   "id": "t3",
   "host": "laptop",
   "harness": "antigravity",
   "name": "Gemini",
   "title": "Report layout check",
   "model": "gemini-4-hydrogen",
   "activity": "waiting",
   "since": "2026-12-28T19:04:00.000Z",
   "lastActiveAt": "2026-12-28T19:05:00.000Z"
  },
  {
   "id": "v1",
   "host": "vps",
   "harness": "hermes",
   "name": "Igris",
   "title": "Morning brief",
   "model": "hermes-agent",
   "activity": "writing",
   "since": "2026-12-28T19:08:00.000Z",
   "lastActiveAt": "2026-12-28T19:10:00.000Z"
  },
  {
   "id": "v2",
   "host": "vps",
   "harness": "hermes",
   "name": "Atlas",
   "title": null,
   "model": "hermes-agent",
   "activity": "sleeping",
   "since": "2026-12-28T11:10:00.000Z",
   "lastActiveAt": "2026-12-28T11:20:00.000Z"
  },
  {
   "id": "v3",
   "host": "vps",
   "harness": "hermes",
   "name": "Dossier",
   "title": "Client digest",
   "model": "hermes-agent",
   "activity": "searching",
   "since": "2026-12-28T19:07:00.000Z",
   "lastActiveAt": "2026-12-28T19:10:00.000Z"
  },
  {
   "id": "v4",
   "host": "vps",
   "harness": "hermes",
   "name": "Nix",
   "title": "Flake update",
   "model": "hermes-agent",
   "activity": "error",
   "since": "2026-12-28T18:58:00.000Z",
   "lastActiveAt": "2026-12-28T18:59:00.000Z"
  },
  {
   "id": "v5",
   "host": "vps",
   "harness": "hermes",
   "name": "Pandr",
   "title": null,
   "model": "hermes-agent",
   "activity": "idle",
   "since": "2026-12-28T19:03:00.000Z",
   "lastActiveAt": "2026-12-28T19:04:00.000Z"
  },
  {
   "id": "v6",
   "host": "vps",
   "harness": "hermes",
   "name": "Janus",
   "title": null,
   "model": "hermes-agent",
   "activity": "sleeping",
   "since": "2026-12-28T14:10:00.000Z",
   "lastActiveAt": "2026-12-28T14:10:00.000Z"
  },
  {
   "id": "v7",
   "host": "vps",
   "harness": "opencode",
   "name": "OpenCode",
   "title": null,
   "model": "deepseek-v4.1-flash",
   "activity": "sleeping",
   "since": "2026-12-28T04:10:00.000Z",
   "lastActiveAt": "2026-12-28T04:10:00.000Z"
  }
 ],
 "hosts": {
  "laptop": {
   "ok": true,
   "note": null,
   "seenAt": "2026-12-28T19:10:00.000Z"
  },
  "vps": {
   "ok": true,
   "note": null,
   "seenAt": "2026-12-28T19:10:00.000Z",
   "name": "pandabox"
  }
 },
 "settings": {
  "vpsTarget": "me@pandabox",
  "hideTitles": false,
  "panelPinned": false,
  "notifyAt": 80,
  "startWithWindows": false
 }
};
