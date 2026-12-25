# react-router-serve shutdown reproduction

After one page view, a PostgreSQL connection stays idle in a pool.
Does a single SIGTERM or SIGINT stop the server process? On
`@react-router/serve` 8.5.5 the HTTP listener closes but the process stays alive.

## 1. Get the app

Use a Linux shell (including WSL 2) with Git, Node.js and pnpm. Tested with
Node 26.15.1, pnpm 12.30.1 and PostgreSQL 18.7. Run all shell commands in
the same terminal so the application inherits `DATABASE_URL`.

```sh
git clone https://github.com/tats-u/react-router-serve-shutdown-repro.git
cd react-router-serve-shutdown-repro
pnpm install --frozen-lockfile
```

## 2. Start PostgreSQL

Choose **one** option. Only the database runs in a container. No local
PostgreSQL tools or SQL setup are needed for the container options.

### Docker (tested on Linux)

Start Docker, then run the following. The first run downloads the image.
For Podman or nerdctl, substitute that command for `docker` throughout.

```sh
docker run --rm -d --name rr-shutdown-db \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=rr_shutdown \
  -p 127.0.0.1:55432:5432 docker.io/library/postgres:18
docker exec rr-shutdown-db pg_isready -h 127.0.0.1 -U postgres -d rr_shutdown
```

Repeat the **second command only** until it says `accepting connections`.
The image creates the database and the default user `postgres`. The password
`postgres` is for this disposable, loopback-only demo. Port 55432 on the host
forwards to 5432 inside the container.

### Windows with wslc

[Microsoft's WSL container CLI](https://learn.microsoft.com/windows/wsl/wsl-container)
ships with WSL 2.9.3 or later. Check with `wsl --version` in PowerShell and
use `wsl --update` if needed. Run these two commands in **PowerShell**:

```powershell
wslc run --rm -d --name rr-shutdown-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=rr_shutdown -p 127.0.0.1:55432:5432 docker.io/library/postgres:18
wslc exec rr-shutdown-db pg_isready -h 127.0.0.1 -U postgres -d rr_shutdown
```

Repeat the second command until it says `accepting connections`. Return to
the **WSL Linux shell** for the tests. This option requires Windows localhost
to be reachable from Linux, for example with [mirrored networking](https://learn.microsoft.com/windows/wsl/networking#mirrored-mode-networking).
If the connection check below fails with WSL's default NAT, use Docker
inside Linux instead. The wslc commands have not been tested on Windows here.

### Existing PostgreSQL (optional)

If your local role can create databases, run `createdb rr_shutdown` and
use your own credentials and port in the URL below (usually 5432).
The app creates a single sequence named `rr_page_views`.

## 3. Connect and build

For either container, copy this exact URL into the Linux shell:

```sh
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55432/rr_shutdown'
node -e 'const c = new (require("pg").Client)({connectionString: process.env.DATABASE_URL}); c.connect().then(() => { console.log("Connected"); return c.end() })'
```

Wait for `Connected` before continuing. If port 55432 was already in use,
choose a free host port in both the run command and the URL. Leave the
container port at 5432.

## 4. Reproduce and compare

```sh
pnpm build
GRACE_MS=10000 pnpm test
```

**Expected reproduction on 8.5.5:** two failures with `still alive after
10000 ms`. Each test starts a fresh server on port 3456 (override with
`PORT`), reads one complete HTTP 200 response with keep-alive disabled,
then signals the Node PID directly. After 250 ms the server refuses new
connections. The test sends SIGKILL after the deadline to clean up.

Now run the control in the same shell:

```sh
ALLOW_EXIT_ON_IDLE=1 pnpm test
```

**Expected control:** both tests pass. The app has no signal handlers.
It sets `idleTimeoutMillis: 0` to disable idle eviction (pg defaults to
10 seconds). The control lets Node exit with an idle connection. It does
not call or await `pool.end()`.

To see the page separately, run `HOST=127.0.0.1 PORT=3000 ALLOW_EXIT_ON_IDLE=1 pnpm start`,
visit http://127.0.0.1:3000/ and press Ctrl+C when done.

## 5. Clean up

Stop only the demo container you started. The `--rm` flag removes the
container on exit. Treat its data as disposable.

- Docker, Podman or nerdctl — run `docker stop rr-shutdown-db` with your chosen CLI.
- wslc — run `wslc container stop rr-shutdown-db` in PowerShell.
