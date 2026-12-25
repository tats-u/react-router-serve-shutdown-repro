# react-router-serve shutdown reproduction

A single SSR page increments a PostgreSQL sequence. The first GET opens one
pooled connection. The app installs no signal handlers.

## Run on Linux

Tested with Node 26.15.1, pnpm 12.30.1 and PostgreSQL 18.7. Use a disposable
database where the user can create a sequence. For example, with a local
PostgreSQL installation and a role that can create databases:

```sh
createdb rr_shutdown
export DATABASE_URL="postgresql://localhost/rr_shutdown"
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

Adjust the URL for your PostgreSQL credentials. The test needs a free TCP
port (3456 by default, override with PORT). To see the page separately,
run `HOST=127.0.0.1 PORT=3000 pnpm start` and open http://127.0.0.1:3000/.

## Read the results

Both tests should fail on 8.5.5 with "still alive". Each starts a fresh
CLI process directly, reads the entire HTTP response with keep-alive
disabled, then sends one signal to that PID. After 250 ms a new TCP
connection should be refused. The test sends SIGKILL if the child outlives
the grace period. This simulates a supervisor's deadline.

```sh
GRACE_MS=10000 pnpm test
ALLOW_EXIT_ON_IDLE=1 pnpm test
```

The second command should pass. The pool normally keeps idle sockets
referenced. This example deliberately disables idle eviction with
`idleTimeoutMillis: 0` (pg defaults to 10 seconds). The control lets Node
exit with an idle connection. It does not call or await `pool.end()`.

The only persistent database object is the sequence `rr_page_views`.
