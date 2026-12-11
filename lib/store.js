/*
  store.js

  Opens the game's database. Without DATABASE_URL it is the SQLite file
  data/yourstory.db, exactly as before. With DATABASE_URL (a Postgres
  connection string, as on Render) Postgres is where the data lives, and
  the game keeps working on SQLite, unchanged:

    1. At startup the server creates its tables in an in-memory SQLite
       database, then calls db.restore(), which copies every row from
       Postgres into it (read synchronously by lib/pg-dump.js in a child
       process, since the server's startup code is synchronous).
    2. From then on every write (run() of an INSERT, UPDATE or DELETE, and
       BEGIN/COMMIT/ROLLBACK) is applied to SQLite at once and queued, in
       order, for Postgres. Reads never wait for the network.

  So the server reads Postgres once, at startup, and only one server
  process should use the database at a time (Render's single web
  instance). db.flush() waits until every queued write has reached
  Postgres; the server calls it before exiting.

  The Postgres tables are made from the SQLite ones (pgSchema): the same
  columns, INTEGER as BIGINT, the same primary keys and defaults.
*/

const path = require('path'); // paths
const { execFileSync } = require('child_process'); // run pg-dump.js synchronously
const { DatabaseSync } = require('node:sqlite'); // built-in SQLite

const NOW_SQLITE = "datetime('now')"; // SQLite's timestamp expression in this code
const NOW_PG = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')"; // the same text in Postgres

// Connection settings: Render's external URLs need SSL, internal ones do not
function pgConfig(url) {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || !/@[^/]*\./.test(url); // localhost, or a host with no domain (Render internal)
  return { connectionString: url, ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } };
}

// SQLite SQL as written in this project → Postgres
function toPg(sql) {
  let n = 0;
  return sql
    .split(NOW_SQLITE).join(NOW_PG)
    .replace(/\?/g, () => `$${++n}`); // ? placeholders → $1, $2… (no literal ? appears in this project's SQL)
}

const quote = (name) => `"${name.replace(/"/g, '""')}"`;

// CREATE TABLE / ADD COLUMN statements for Postgres matching every table of
// a SQLite database
function pgSchema(sqlite) {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const statements = [];
  for (const { name } of tables) {
    const cols = sqlite.prepare(`SELECT name, type, dflt_value AS dflt, pk FROM pragma_table_info(${quote(name).replace(/"/g, "'")})`).all();
    const defs = cols.map((c) => {
      const type = /INT/i.test(c.type) ? 'BIGINT' : 'TEXT';
      let dflt = '';
      if (c.dflt) dflt = ` DEFAULT ${c.dflt.includes('datetime') ? `(${NOW_PG})` : c.dflt}`;
      return { name: c.name, sql: `${quote(c.name)} ${type}${dflt}` };
    });
    const pk = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => quote(c.name));
    statements.push(`CREATE TABLE IF NOT EXISTS ${quote(name)} (${defs.map((d) => d.sql).join(', ')}${pk.length ? `, PRIMARY KEY (${pk.join(', ')})` : ''})`);
    for (const d of defs) statements.push(`ALTER TABLE ${quote(name)} ADD COLUMN IF NOT EXISTS ${d.sql}`);
  }
  return statements;
}

// Tables whose primary key is SQLite's own row id (INTEGER PRIMARY KEY):
// a new row's id is chosen by SQLite, so the row is copied to Postgres
// as it is rather than replaying the INSERT
function rowidTables(sqlite) {
  const out = new Map();
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  for (const { name } of tables) {
    const cols = sqlite.prepare(`SELECT name, type, pk FROM pragma_table_info('${name}')`).all();
    const pk = cols.filter((c) => c.pk > 0);
    if (pk.length === 1 && /^INTEGER$/i.test(pk[0].type)) out.set(name.toLowerCase(), { pk: pk[0].name, columns: cols.map((c) => c.name) });
  }
  return out;
}

class MirroredDb {
  constructor(url) {
    this.url = url;
    this.sqlite = new DatabaseSync(':memory:');
    this.mirroring = false; // turned on by restore()
    this.queue = [];
    this.running = null;
    this.client = null;
    this.failures = 0;
  }

  // Copy every row from Postgres into the in-memory database, create any
  // missing Postgres tables or columns, then start sending writes
  restore() {
    const out = execFileSync(process.execPath, [path.join(__dirname, 'pg-dump.js')], {
      env: process.env, maxBuffer: 1024 * 1024 * 1024, encoding: 'utf8',
    });
    const dump = JSON.parse(out);
    let total = 0;
    this.sqlite.exec('PRAGMA foreign_keys = OFF'); // tables arrive in any order; the rows were consistent when written
    this.sqlite.exec('BEGIN');
    for (const [table, rows] of Object.entries(dump)) {
      const cols = new Set(this.sqlite.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name));
      if (cols.size === 0 || rows.length === 0) continue; // a table this version no longer has, or empty
      for (const row of rows) {
        const names = Object.keys(row).filter((k) => cols.has(k) && row[k] !== null);
        this.sqlite.prepare(`INSERT OR REPLACE INTO ${quote(table)} (${names.map(quote).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`)
          .run(...names.map((k) => row[k]));
      }
      total += rows.length;
    }
    this.sqlite.exec('COMMIT');
    this.sqlite.exec('PRAGMA foreign_keys = ON');
    this.rowid = rowidTables(this.sqlite);
    for (const sql of pgSchema(this.sqlite)) this.send(sql, []);
    this.mirroring = true;
    console.log(`Database: Postgres (${total} rows loaded)`);
  }

  send(sql, params) {
    this.queue.push({ sql, params });
    if (!this.running) this.running = this.drain();
  }

  async connect() {
    if (this.client) return this.client;
    const { Client } = require('pg');
    const client = new Client(pgConfig(this.url));
    client.on('error', (err) => { console.error(`Postgres connection lost: ${err.message}`); this.client = null; });
    await client.connect();
    this.client = client;
    return client;
  }

  async drain() {
    while (this.queue.length) {
      const { sql, params } = this.queue[0];
      try {
        const client = await this.connect();
        await client.query(sql, params);
        this.queue.shift();
      } catch (err) {
        if (err.severity) { // Postgres rejected the statement: log it and go on
          this.failures++;
          console.error(`Postgres write failed (${err.message}): ${sql.replace(/\s+/g, ' ').slice(0, 200)}`);
          this.queue.shift();
        } else { // no connection: wait and try the same statement again
          console.error(`Postgres unreachable (${err.message}); retrying in 5 s`);
          this.client = null;
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
    }
    this.running = null;
  }

  // Resolves once every queued write has reached Postgres
  async flush() {
    while (this.running) await this.running;
  }

  exec(sql) {
    this.sqlite.exec(sql);
    if (!this.mirroring) return;
    const word = sql.trim().split(/\s+/)[0].toUpperCase();
    if (['BEGIN', 'COMMIT', 'ROLLBACK', 'INSERT', 'UPDATE', 'DELETE'].includes(word)) this.send(toPg(sql), []);
  }

  prepare(sql) {
    const stmt = this.sqlite.prepare(sql);
    const word = sql.trim().split(/\s+/)[0].toUpperCase();
    const write = ['INSERT', 'UPDATE', 'DELETE'].includes(word);
    const insertInto = word === 'INSERT' && (sql.match(/^\s*INSERT\s+INTO\s+(\w+)/i) || [])[1];
    const db = this;
    return {
      get: (...a) => stmt.get(...a),
      all: (...a) => stmt.all(...a),
      run(...args) {
        const info = stmt.run(...args);
        if (!db.mirroring || !write || info.changes === 0) return info;
        const own = insertInto && db.rowid.get(insertInto.toLowerCase());
        if (own) { // copy the new row, with the id SQLite gave it
          const row = db.sqlite.prepare(`SELECT * FROM ${quote(insertInto)} WHERE rowid = ?`).get(info.lastInsertRowid);
          const names = Object.keys(row);
          db.send(
            `INSERT INTO ${quote(insertInto)} (${names.map(quote).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) ` +
            `ON CONFLICT (${quote(own.pk)}) DO UPDATE SET ${names.filter((n) => n !== own.pk).map((n) => `${quote(n)} = excluded.${quote(n)}`).join(', ')}`,
            names.map((n) => row[n]),
          );
        } else {
          db.send(toPg(sql), args);
        }
        return info;
      },
    };
  }
}

// The database for this process: a MirroredDb on Postgres when
// DATABASE_URL is set, else the SQLite file (restore() and flush() do nothing)
function openDatabase(file) {
  if (process.env.DATABASE_URL) return new MirroredDb(process.env.DATABASE_URL);
  const db = new DatabaseSync(file);
  db.restore = () => console.log(`Database: SQLite (${path.basename(file)})`);
  db.flush = async () => {};
  return db;
}

module.exports = { openDatabase, pgConfig, pgSchema, quote };
