# react-router-serve shutdown reproduction

After one page view, a PostgreSQL connection stays idle in a pool.
Does a single SIGTERM or SIGINT stop the server process? On
`@react-router/serve` 8.5.5 the HTTP listener closes but the process stays alive.

## 1. Get the app

Use a Linux shell (including WSL 2) for automated tests. Manual reproduction
also works in PowerShell on Windows. Both require Git, Node.js and pnpm. Tested
with Node 26.15.1, pnpm 12.30.1 and PostgreSQL 18.7. Set `DATABASE_URL` in
the terminal that runs the application.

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

Repeat the second command until it says `accepting connections`. For manual
reproduction in PowerShell, continue with section 5. For automated tests,
return to the **WSL Linux shell**. In that case, Windows localhost must be
reachable from Linux, for example with [mirrored networking](https://learn.microsoft.com/windows/wsl/networking#mirrored-mode-networking).
If the connection check below fails with WSL's default NAT, use Docker
inside Linux instead. The wslc commands have not been tested on Windows here.

### Existing PostgreSQL (optional)

If your local role can create databases, run `createdb rr_shutdown` and
use your own credentials and port in the URL below (usually 5432).
The app creates a single sequence named `rr_page_views`.

## 3. Connect to PostgreSQL (Linux)

For either container, copy this exact URL into the Linux shell:

```sh
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55432/rr_shutdown'
node -e 'const c = new (require("pg").Client)({connectionString: process.env.DATABASE_URL}); c.connect().then(() => { console.log("Connected"); return c.end() })'
```

Wait for `Connected` before continuing. If port 55432 was already in use,
choose a free host port in both the run command and the URL. Leave the
container port at 5432.

## 4. Automated reproduction and control (Linux)

Run the tests with Linux Node.js (`node -p process.platform` should print
`linux`), including when PostgreSQL runs in wslc. On Windows, Node.js
`child.kill()` forcibly terminates the child for both SIGTERM and SIGINT,
so the tests reject Windows Node.js to prevent false passes.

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

## 5. Manual reproduction (cross-platform, especially Windows)

The automated test cannot reproduce graceful shutdown on Windows because
[`child.kill()`](https://nodejs.org/api/child_process.html#subprocesskillsignal)
forcibly terminates the process. A real Ctrl+C in a terminal allows the
server's SIGINT handler to run. With PostgreSQL running, start the server
in the project directory using the commands for your shell.

**Linux/macOS (POSIX shell)**

```sh
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55432/rr_shutdown'
export HOST=127.0.0.1 PORT=3000
unset ALLOW_EXIT_ON_IDLE
pnpm build
pnpm start
```

**Windows (PowerShell)**

```powershell
$env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55432/rr_shutdown'
$env:HOST = '127.0.0.1'
$env:PORT = '3000'
Remove-Item Env:ALLOW_EXIT_ON_IDLE -ErrorAction SilentlyContinue
pnpm build
pnpm start
```

1. Visit http://127.0.0.1:3000/ in a browser or run `curl http://127.0.0.1:3000/`
   (`curl.exe` on Windows) in another terminal and wait for a complete HTTP
   200 response.
2. Press Ctrl+C once in the server terminal. The HTTP listener closes, but
   the server process stays alive because of the idle database connection.
3. Stop the remaining demo server with a second Ctrl+C.

The first request is essential. If you press Ctrl+C before accessing the
page, the pool has no open database connection and the server exits on the
first interrupt.

### Differences between script runners on Linux and Windows

After a successful GET and one Ctrl+C, **the server stayed alive in all
three cases**. Only `node --run start` returned the shell prompt. We checked
the processes after two seconds on both platforms using Node.js 26.15.1
and pnpm 12.30.1.

| Command | Launcher | Server | Shell prompt returned |
| --- | --- | --- | --- |
| `pnpm start` | Alive | Alive | No |
| `node --run start` | Exited | Alive | Yes |
| `node node_modules/@react-router/serve/bin.cjs build/server/index.js` | No separate launcher | Alive | No |

On Debian 13, we opened the page in Chromium and sent Ctrl+C through a
pseudo-terminal running interactive Bash. All three servers refused new
connections within 250 ms and still had an established PostgreSQL connection
after 10 seconds. With `node --run start`, both the intermediate `/bin/sh`
and the server survived the launcher. Before the first GET, one Ctrl+C
stopped every process in all three cases.

On Windows, we verified the process lifetimes using `node.exe` and `pnpm.exe`
directly. Running through proto's shims gave the same terminal behavior.
See also [Node.js issue #58662](https://github.com/nodejs/node/issues/58662).

### Check the server PID after Ctrl+C

Use a second terminal. Record the PID **before** pressing Ctrl+C because
the listening socket disappears. Afterward, repeat only the last command
to check that same PID.

**Linux** (with `ss` from iproute2)

```sh
server_pid=$(ss -H -ltnp 'sport = :3000' | sed -n 's/.*pid=\([0-9]*\).*/\1/p')
ps -p "$server_pid" -o pid,ppid,stat,args
```

If the launcher has exited, confirm the PID still belongs to the demo
server and send it a second interrupt with `kill -INT "$server_pid"`.

**Windows (PowerShell)**

```powershell
$serverPid = (Get-NetTCPConnection -LocalPort 3000 -State Listen).OwningProcess
Get-Process -Id $serverPid
```

If the demo server is still running after `node --run start` has returned,
stop that server with `Stop-Process -Id $serverPid`.

## 6. Clean up

Stop only the demo container you started. The `--rm` flag removes the
container on exit. Treat its data as disposable.

- Docker, Podman or nerdctl — run `docker stop rr-shutdown-db` with your chosen CLI.
- wslc — run `wslc container stop rr-shutdown-db` in PowerShell.
