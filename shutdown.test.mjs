import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createConnection } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

assert.notEqual(process.platform, "win32", "Run this test with Linux Node.js (e.g. in WSL). Windows child.kill() forcibly terminates the process even for SIGTERM and SIGINT.");

const host = "127.0.0.1";
const port = Number(process.env.PORT || 3456);
const grace = Number(process.env.GRACE_MS || 3000);

for (const signal of ["SIGTERM", "SIGINT"]) {
  test(`exit after one ${signal} following a completed GET`, async (t) => {
    const child = spawn(process.execPath, [
      "node_modules/@react-router/serve/bin.cjs",
      "build/server/index.js",
    ], {
      env: { ...process.env, HOST: host, PORT: String(port) },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = once(child, "exit");
    t.after(async () => {
      if (child.kill("SIGKILL")) {
        const [, reason] = await exited;
        t.diagnostic(`Cleanup sent SIGKILL. Observed exit signal ${reason}`);
      }
    });

    const ready = once(child.stdout, "data", { signal: AbortSignal.timeout(10000) });
    const [line] = await Promise.race([ready, exited]);
    assert.match(String(line), /\[react-router-serve\]/);
    const response = await fetch(`http://${host}:${port}/`, {
      headers: { Connection: "close" },
      signal: AbortSignal.timeout(10000),
    });
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /Refresh to count another visit/);

    const start = Date.now();
    assert.ok(child.kill(signal));
    t.diagnostic(`GET / 200, sent ${signal} to PID ${child.pid}`);
    await delay(250);
    const socket = createConnection({ host, port });
    try {
      await assert.rejects(once(socket, "connect"), { code: "ECONNREFUSED" });
      t.diagnostic("New TCP connection refused");
    } finally {
      socket.destroy();
    }

    const result = await Promise.race([
      exited,
      delay(Math.max(0, grace - (Date.now() - start)), null, { ref: false }),
    ]);
    assert.ok(result, `PID ${child.pid} still alive after ${grace} ms`);
    t.diagnostic(`Exit code ${result[0]}, signal ${result[1]}`);
    assert.ok(result[0] === 0 || result[1] === signal);
  });
}
