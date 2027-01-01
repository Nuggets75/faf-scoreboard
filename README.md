# FAF Scoreboard

A remote controlled scoreboard for OBS casts. It runs on a server (Docker) or
as an exe on one PC; everyone else only gets links:

- **The layout specialist** builds the scoreboard.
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

- **On a server** open its address: it starts a new project. **The exe**:
  its window shows the addresses, your browser opens the project you used
  last. Keep the window open during the cast; closing it
  stops the scoreboard for everyone.
- **COPY LINK (OBS browser source)**: for the streamer. In OBS: Sources, +,
  Browser, paste it, width and height = the scoreboard size (650 x 150 by
  default). The background is always transparent. The link itself stays
  hidden under the button until you click the eye, so it never shows on a
  stream.
- **COPY EDITOR LINK**: for editors. Set a password next to it and anyone
  opening the project needs it, the editor link alone is then not enough.
  Keep the editor link and the password somewhere: a cleared browser forgets
  its project list and logins, and without them the project can not be
  opened again.
- **PUSH CHANGES** sends the scoreboard as it is now, in the layout you are
  looking at. The red dot means OBS shows something older.
- **Suitcase button** (bottom left): projects (open, rename, new, delete) and
  layouts. On a server everyone sees the projects they opened themselves, and
  the bin only takes a project off that list: it stays on the server and its
  links keep working. On the exe's PC the list has every project and the bin
  deletes.
- **Field setup**: AText fields are free texts (stage, round). Team fields
  exist once per team; click one to place it on the scoreboard. The pencil
  (hover an AText button or a Team 1 button) renames a field for every team:
  "Image 1" becomes "Player Card" everywhere, its score values and elements
  keep following it. Hovering a field's name shows its type. The eraser
  deletes fields. Drag the panel's edge to resize it, the arrow folds it away.
- **Score sets** hold one team's values. Routing picks which set fills which
  team's fields, so swapping sides or the next match is one click. A CScore's
  rounds are picked by their picture (the field's first element in this
  layout) or typed as numbers. Drag the panel's left edge to resize it.
- **Elements**: the eye (element manager or details) hides an element, in
  the editor and, once pushed, on the stream. Shift click elements (list or
  viewport) to select several; dragging one moves them all, the arrow keys
  nudge them, Delete deletes them. Free images can be tinted with any team's
  colour field, CScores with their team's.
- **Sync**: each setting of a placed field can follow the other instances of
  that field in the same layout; every layout has its own, so a duplicated
  layout can get other font sizes. Lit icon: synced, click to unlink. Unlit
  icon: top left half takes the synced value, bottom right half gives this
  value to all.
- **Viewport**: mouse wheel zooms (30 to 400 percent), hold the right mouse
  button to move the view, the round arrow resets it. A right click on a
  CScore round shows its next variant (shift: the one before) in the score
  set routed to that team, like typing it there: push to put it on the
  stream.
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
- `ADMIN_PASSWORD`: the server owner's password for `/admin`, a list of
  every project on the server (size, last used) to delete the ones nobody
  needs. Without it that page is off.
- A host directory instead of a volume (`-v ./data:/data`) must be writable by
  the container user (uid 1000): `sudo chown 1000:1000 ./data`.

On a server:

- Nobody sees anybody else's projects: the suitcase window shows the
  projects opened in that browser. Whoever can open a project can rename it;
  only the owner deletes projects, on `/admin`.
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
