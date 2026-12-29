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
   "seenAt": "2026-12-28T19:10:00.000Z",
   "load": {
    "at": "2026-12-28T19:09:59.000Z",
    "cpu": 20.7,
    "cores": 16,
    "memory": { "used": 19327352832, "total": 34088157184 },
    "swap": null,
    "disk": { "used": 612032839680, "total": 1022488477696 },
    "uptimeSeconds": 95400,
    "cpuHistory": [
     18.3, 14, 15.4, 12.9, 10, 12.8, 21.9, 26.3, 29.2, 25.1, 30.3, 35.9, 44.5, 52.6, 56.7, 61.6, 55, 45.6, 38.4, 26.2,
     21.1, 22.8, 25.7, 29.4, 32.1, 22.8, 24, 25.7, 24.6, 19.3, 20.1, 15.6, 24.8, 30.7, 32.5, 36.8, 61.1, 84.1, 100, 91.2,
     64.7, 43.1, 34.7, 28.9, 21.8, 19.1, 24.4, 17.1, 12.7, 20, 25.1, 38, 44.3, 37.5, 35.6, 23.2, 20.3, 16.5, 20.3, 17.7
    ]
   }
  },
  "vps": {
   "ok": true,
   "note": null,
   "seenAt": "2026-12-28T19:10:00.000Z",
   "name": "pandabox",
   "load": {
    "at": "2026-12-28T19:09:58.000Z",
    "cpu": 12.8,
    "cores": 4,
    "memory": { "used": 3634000000, "total": 8265000000 },
    "swap": { "used": 1500000000, "total": 2147000000 },
    "disk": { "used": 91921690624, "total": 159356207104 },
    "uptimeSeconds": 188168,
    "cpuHistory": [
     8.1, 9.9, 8.5, 9, 11.5, 8.7, 10.9, 24.6, 38.2, 28.4, 12.6, 7.6, 5.8, 6.7, 4.7, 7.4, 10.3, 12.6, 12.8, 14.2,
     9.6, 8.3, 11.9, 14, 14.9, 21.4, 27.5, 36.8, 43, 47.4, 50, 45.6, 39.2, 34, 24.2, 14.7, 8.7, 5.9, 8.2, 7.4,
     6.6, 5, 9.3, 9.1, 9.2, 12.5, 19.4, 23.6, 22.1, 12.7, 6, 6, 5.3, 9.6, 7.1, 7.9, 10, 9.1, 12, 10.8
    ]
   }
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
