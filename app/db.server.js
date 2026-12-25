import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL");

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  idleTimeoutMillis: 0,
  allowExitOnIdle: process.env.ALLOW_EXIT_ON_IDLE === "1",
});
