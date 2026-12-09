# FAF Scoreboard

A remote controlled scoreboard for OBS casts. One person runs it (the exe on
their PC, or a server), everyone else only gets links:

- **The host** (the layout specialist) runs FAF Scoreboard and builds the
  scoreboard.
- **Editors** (co-casters, score keepers) open the editor link from anywhere,
  see every change live and can push.
- **The streamer** adds the OBS link as a browser source once, nothing else.

Nothing reaches the stream until someone presses PUSH CHANGES.

## Download

[FAF-Scoreboard.exe](https://github.com/Nuggets75/faf-scoreboard/releases/latest/download/FAF-Scoreboard.exe)
(always the newest build).

- Windows shows "Windows protected your PC" because the exe is not signed:
  More info, Run anyway.
- Windows Firewall asks once: allow it, or nobody else can reach it.
- **Forward TCP port 8097** on your router to the PC running the exe. The
  share links use your public IP and port 8097, so without the forward they
  only work in your own network.

## Use

- **Start the exe**. Its window shows the addresses, your browser opens the
  project you used last. Keep the window open during the cast; closing it
  stops the scoreboard for everyone.
- **COPY LINK (OBS browser source)**: for the streamer. In OBS: Sources, +,
  Browser, paste it, width and height = the scoreboard size (650 x 150 by
  default). The background is always transparent.
- **COPY EDITOR LINK**: for editors. Set a password next to the button and the
  link asks for it.
- **PUSH CHANGES** sends the scoreboard as it is now, in the layout you are
  looking at. The red dot means OBS shows something older.
- **Suitcase button** (bottom left): projects (open, rename, delete, new) and
  layouts. The project list only shows on the host's PC; other PCs see the
  projects they opened before.
- **Field setup**: AText fields are free texts (stage, round). Team fields
  exist once per team; click one to place it on the scoreboard. The eraser
  deletes fields. Drag the panel's edge to resize it, the arrow folds it away.
- **Score sets** hold one team's values. Routing picks which set fills which
  team's fields, so swapping sides or the next match is one click.
- **Sync**: each setting of a placed field can follow the other instances of
  that field. Lit icon: synced, click to unlink. Unlit icon: top left half
  takes the synced value, bottom right half gives this value to all.
- **Viewport**: mouse wheel zooms (30 to 400 percent), hold the right mouse
  button to move the view, the round arrow resets it.
- **Import** (the arrow next to SCORE SETS): FAF tournaments or Challonge.
  Challonge needs an API key (challonge.com, Settings, Developer API); it is
  kept in that browser only.
- The image button with the down arrow saves the scoreboard as a PNG with a
  transparent background.

Projects are saved in `%APPDATA%\FAF Scoreboard\projects`, one folder per
project named after it, uploaded images and fonts under their own names. Copy
that folder to back them up or move them to another PC.

## Docker

For a server instead of a PC. GitHub Actions publishes the newest build from
`main` (`.github/workflows/docker.yml`):

```
docker run -d -p 8097:8097 -v faf-data:/data -e PUBLIC_URL=https://scores.example.org --name faf-scoreboard ghcr.io/nuggets75/faf-scoreboard:latest
```

Or build it yourself: `docker build -t faf-scoreboard .` and use
`faf-scoreboard` as the image above.

- `PUBLIC_URL`: the address people reach the server at. The share links use
  it. Without it they use the address the editor was opened with.
- `PORT`: port the server listens on (default 8097). Change `-p` to match,
  e.g. `-e PORT=9000 -p 9000:9000`.
- `DATA_DIR`: where projects and uploaded files are saved (default `/data`,
  keep it on a volume).
- A host directory instead of a volume (`-v ./data:/data`) must be writable by
  the container user (uid 1000): `sudo chown 1000:1000 ./data`.

On a server:

- There is no project list: the suitcase window shows the projects opened in
  that browser. Whoever has a project's editor link can rename and delete it.
- Anyone who can reach the server can create projects and upload files. On a
  public server put it behind a firewall/VPN or an authenticating reverse
  proxy.

## Build

GitHub Actions builds the exe on every push to `main` and replaces the
`latest` release (`.github/workflows/windows-app.yml`). By hand, on Windows:

```
npm install
npm run build
npm run exe        # build/FAF-Scoreboard.exe
```

## Develop

```
npm start          # server on 8097, projects in ./data
npm run dev        # editor with hot reload on 5173, talks to the server
npm test
```
