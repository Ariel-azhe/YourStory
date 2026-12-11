/*
  pg-dump.js

  Prints every table of the Postgres database in DATABASE_URL as JSON,
  { table: [row, …] }. Run by lib/store.js (restore) in a child process so
  that the server can read Postgres synchronously at startup. Tables that do
  not exist yet (the first start) simply print as {}.
*/

const { Client, types } = require('pg');
const { pgConfig, quote } = require('./store.js');

types.setTypeParser(20, Number); // BIGINT → number (ids are far below 2^53)

(async () => {
  const client = new Client(pgConfig(process.env.DATABASE_URL));
  await client.connect();
  const { rows: tables } = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
  );
  const out = {};
  for (const { table_name: name } of tables) {
    out[name] = (await client.query(`SELECT * FROM ${quote(name)}`)).rows;
  }
  await client.end();
  process.stdout.write(JSON.stringify(out));
})().catch((err) => {
  console.error(`Could not read Postgres: ${err.message}`);
  process.exit(1);
});
