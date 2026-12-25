import { pool } from "./db.server";

export async function loader() {
  await pool.query("CREATE SEQUENCE IF NOT EXISTS rr_page_views");
  const { rows } = await pool.query("SELECT nextval('rr_page_views') AS views");
  return rows[0];
}

export default function App({ loaderData }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>Page views</title>
      </head>
      <body style={{ fontFamily: "system-ui", margin: "10vh 10vw" }}>
        <main>
          <h1>Page views</h1>
          <p style={{ fontSize: "4rem", margin: 0 }}>{loaderData.views}</p>
          <p>Refresh to count another visit.</p>
        </main>
      </body>
    </html>
  );
}
