# FAF Scoreboard

A remote controlled scoreboard for OBS casts. One program on the streaming PC:
it opens the editor in your browser and serves the scoreboard to OBS.
Nothing reaches the stream until someone presses PUSH CHANGES.

## Download

[FAF-Scoreboard.exe](https://github.com/Nuggets75/faf-scoreboard/releases/latest/download/FAF-Scoreboard.exe)
(always the newest build).

- Windows shows "Windows protected your PC" because the exe is not signed:
  More info, Run anyway.
- Windows Firewall asks once. Allow it on private networks if other people
  should edit from their PCs; alone you can cancel.

## Use

- **Start the exe** on the streaming PC. Its window shows the addresses and
  your browser opens the project you used last. Keep the window open while
  you cast; close it to stop.
- **COPY LINK (OBS browser source)**: add it in OBS as a Browser source with
  the scoreboard's size (650 x 150 by default). The background is always
  transparent.
- **PUSH CHANGES** sends the scoreboard as it is now, in the layout you are
  looking at, to OBS. The red dot means OBS shows something older.
- **COPY EDITOR LINK** gives a link for other PCs on your network: they can
  edit and push too. From outside your network they need TCP port 8097
  forwarded to the streaming PC and your public IP in place of the address.
  Set a password next to the button and the link asks for it.
- **Projects** (top, on the streaming PC only): open, rename or delete
  projects, or start a new one.
- **Field setup**: AText fields are free texts (stage, round). Team fields
  exist once per team; click one to place it on the scoreboard. The eraser
  deletes fields.
- **Score sets** hold one team's values. Routing picks which set fills which
  team's fields, so swapping sides or the next match is one click.
- **Sync**: each setting of a placed field can follow the other instances of
  that field. Top half of the sync icon: give this value to all. Bottom half:
  take theirs. Click a lit icon to unlink.
- **Import** (the arrow next to SCORE SETS): FAF tournaments or Challonge.
  Challonge needs an API key (challonge.com, Settings, Developer API); it is
  kept in that browser only.
- The image button with the down arrow saves the scoreboard as a PNG with a
  transparent background.

Projects and uploaded files are saved in `%APPDATA%\FAF Scoreboard`. Copy that
folder to back them up or move them to another PC.

## Build

GitHub Actions builds the exe on every push to `main` and replaces the
`latest` release (`.github/workflows/windows-app.yml`). By hand, on Windows:

```
npm install
npm run build
npm run exe        # build/FAF-Scoreboard.exe
```

## Docker

The server also runs as a container, for a server instead of the streaming PC.
GitHub Actions publishes the newest build from `main`
(`.github/workflows/docker.yml`):

```
docker run -d -p 8097:8097 -v faf-data:/data --name faf-scoreboard ghcr.io/nuggets75/faf-scoreboard:latest
```

Or build it yourself: `docker build -t faf-scoreboard .` and use
`faf-scoreboard` as the image above.

- `PORT`: port the server listens on (default 8097). Change `-p` to match,
  e.g. `-e PORT=9000 -p 9000:9000`.
- `DATA_DIR`: where projects and uploaded files are saved (default `/data`,
  keep it on a volume). Leave it at `/data` unless it points at a writable
  mount.
- A host directory instead of a volume (`-v ./data:/data`) must be writable by
  the container user (uid 1000): `sudo chown 1000:1000 ./data`.

In a container:

- The server only treats requests from loopback as "this PC". In a container
  every request arrives over the Docker network, so the project list, rename
  and delete are unavailable, and "copy editor link" on localhost shows the
  container's internal address. Open the editor via the server's real address
  instead.
- "COPY LINK" for the OBS browser source always gives a `localhost` address.
  With the container on another machine, use the server's address instead:
  `http(s)://<server>/obs/<id from the copied link>`.
- Do not combine `--network host` with a reverse proxy on the same host:
  everyone would count as local and could list and delete projects.
- Anyone who can reach the server can create projects and upload files. On a
  public server put it behind a firewall/VPN or an authenticating reverse
  proxy.

## Develop

```
npm start          # server on 8097, projects in ./data
npm run dev        # editor with hot reload on 5173, talks to the server
npm test
```
