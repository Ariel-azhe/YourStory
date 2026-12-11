/*
  push-sqlite.js

  Copies a local SQLite database (by default data/yourstory.db) into the
  Postgres database in DATABASE_URL: creates the tables, then inserts every
  row, skipping rows whose primary key is already there. Safe to run again.

    DATABASE_URL='postgres://…' npm run db:push
    DATABASE_URL='postgres://…' node lib/push-sqlite.js path/to/other.db

  Run it while the deployed server is stopped or before its first start:
  a running server only reads Postgres when it starts.
*/

const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { Client } = require('pg');
const { pgConfig, pgSchema, quote } = require('./store.js');

const file = process.argv[2] || path.join(__dirname, '..', 'data', 'yourstory.db');

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the Postgres connection string');
  const sqlite = new DatabaseSync(file, { readOnly: true });
  const client = new Client(pgConfig(process.env.DATABASE_URL));
  await client.connect();
  for (const sql of pgSchema(sqlite)) await client.query(sql);

  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  await client.query('BEGIN');
  for (const { name } of tables) {
    const rows = sqlite.prepare(`SELECT * FROM ${quote(name)}`).all();
    let added = 0;
    for (const row of rows) {
      const cols = Object.keys(row);
      const res = await client.query(
        `INSERT INTO ${quote(name)} (${cols.map(quote).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT DO NOTHING`,
        cols.map((c) => row[c]),
      );
      added += res.rowCount;
    }
    console.log(`${name}: ${added} of ${rows.length} rows added`);
  }
  await client.query('COMMIT');
  await client.end();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
