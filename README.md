# Tokendew

See how much of your AI subscriptions is left, and watch your agents work on a cosy pixel-art farm.

Tokendew is a small Windows tray app for people who run coding agents all day. **Limits** shows what is left of Claude, Gemini
and Command Code, when each window resets, and how busy your PC and your server are. **Farm** is a live 8-bit scene where every running agent is a creature.

![The farm: every agent is a creature](docs/images/farm-day.png)

| Creature | Who |
|---|---|
| Toothless dino (hatchlings are helpers) | Claude |
| Small panda, one scarf colour per name | [Hermes](https://github.com/NousResearch/hermes-agent) agents |
| Tipsy whale | OpenCode |
| Gigantic ant | Gemini / Antigravity |

A creature that hops with a yellow **!** is waiting for you.

<img src="docs/images/limits.png" alt="The limits panel" width="400">

*(Both pictures show made-up demo data.)*

## Where the numbers come from

```mermaid
flowchart LR
  T["T3 Code's local files<br/>Claude + Gemini limits, live runs"] --> A[Tokendew]
  O["OpenCode on this PC"] --> A
  V["Your server over ssh<br/>Hermes, OpenCode, 9router"] --> A
  A --> L[Limits]
  A --> F[Farm]
```

Tokendew has no account and talks to no provider. It reads what your tools already save, so you see only what you use:

- **Claude and Gemini:** needs [T3 Code](https://github.com/pingdotgg/t3code) on the same PC. The numbers are as fresh as T3 Code's own.
- **Command Code and Hermes (optional):** needs a Linux server you can reach with an SSH key, with Hermes, OpenCode or 9router on it.
  Enter it as `user@host` in the panel's settings. The limits need a file with the official figure on that server, see
  [the contract](docs/CONTRACT.md#command-code-windows). Without one you still see the agents and today's tokens.

It was built for one person's setup. The server paths are at the top of
[`collector/vps_collector.py`](collector/vps_collector.py); change them if yours differ.

## Privacy

- It reads no password, token or key, and no message text. Task titles are shown with anything that looks like a
  password or key cut out; the tray menu can hide them, here and on the phone page.
- It only reads. On the server it runs one Python script over ssh, which installs nothing and ends with the connection.
- Nothing is sent to anybody, unless you set up the optional [phone page](deploy/README.md): then your limits, usage, agents
  with their task titles (kept in memory there, never on disk) and how busy the PC is (CPU, memory, disk, uptime) go to your own server over your tailnet.

## Build and run

You need Windows 10 or 11, the [.NET 10 SDK](https://dotnet.microsoft.com/download) and the WebView2 runtime (part of Windows 11).

```powershell
dotnet publish src\Tokendew\Tokendew.csproj -c Release -o dist\Tokendew
dist\Tokendew\Tokendew.exe          # or run install.ps1 for a Start menu entry
```

Left-click the sprout in the tray for Limits, right-click it for the menu. Settings and logs are in `%LOCALAPPDATA%\Tokendew`.
The app is not signed, so Windows may ask before the first start.

Tests:

```powershell
dotnet test
python -m unittest discover collector
node --test tests/panel-settings.test.mjs tests/bridge.test.mjs tests/machine-load.test.mjs
```

Data shapes and safety rules are in [docs/CONTRACT.md](docs/CONTRACT.md), the characters in [docs/CAST.md](docs/CAST.md).

## Licence

[MIT](LICENSE). All art is original and drawn in code. Not affiliated with any product named here.
