# Phone page on your server

`tokendew-server` shows the Tokendew pages to your phone over your own tailnet. It listens on 127.0.0.1 only and needs Linux x64 with
systemd, `python3`, time zone data (`tzdata`; on Ubuntu 24.04 or Debian 13 and later also `tzdata-legacy`) and Tailscale with HTTPS certificates turned on. Run it as the user whose ssh address
Tokendew uses today, so it can read the same databases. No .NET is needed on the server. Replace `me@pandabox` with your own.

## Install or update

On the PC, in this repository:

```powershell
dotnet publish src/Tokendew.Server -c Release -r linux-x64 --self-contained -o dist/tokendew-server
ssh me@pandabox "systemctl --user stop tokendew; rm -rf tokendew-server; mkdir -p .config/systemd/user"
scp -r dist/tokendew-server me@pandabox:
scp deploy/tokendew.service me@pandabox:.config/systemd/user/
```

On the server:

```sh
chmod +x ~/tokendew-server/tokendew-server
sudo loginctl enable-linger "$USER"          # keeps it running after you log out
systemctl --user daemon-reload
systemctl --user enable --now tokendew
curl -sI -X GET http://127.0.0.1:8790/       # expect 302
sudo tailscale serve --bg --https=8446 http://127.0.0.1:8790
tailscale serve status                       # shows the address, for example https://pandabox.<tailnet>.ts.net:8446
```

Use `tailscale serve`, never `tailscale funnel`: funnel would put the page on the internet.

Then enter that address in Tokendew under Settings, "Phone page address", and open it on the phone.

## Look inside

```sh
systemctl --user status tokendew
journalctl --user -u tokendew -f
```

## Undo

First empty "Phone page address" in Tokendew, then on the server:

```sh
sudo tailscale serve --https=8446 off
systemctl --user disable --now tokendew
rm -rf ~/.config/systemd/user/tokendew.service ~/tokendew-server ~/.local/share/tokendew-server
systemctl --user daemon-reload
sudo loginctl disable-linger "$USER"         # only if nothing else of yours needs it
```
