/*
  cache.js

  A shared store of AI-generated trees, so the same spot in the game is
  only ever generated once, whoever reaches it. A spot is a nation plus the
  options chosen so far, from the first decision on (their option ids
  joined with "/", or "" for the start of the game). Each entry is the
  AI's parsed reply exactly as it came back; server.js turns it into a
  student's own nodes with normalise() (ai/schema.js).

  Entries are also stamped with the prompt version that produced them: a
  fingerprint of ai/prompts/system.md (sections 1-9; section 10 is only
  about outcome reports), ai/prompts/state.md and the response schema.
  Editing the prompt therefore starts a fresh set of cached trees,
  while the old ones stay in the table (trees saved before versioning are
  marked "original"). Entries for the current version are used first; an
  older version's entry is used only when the AI cannot be reached.

  server.js reads it before calling the AI and adds every successful live
  generation to it. ai/pregenerate.js fills it ahead of time, e.g. before
  a demo. Set AI_CACHE=0 in .env to always call the AI instead.

  A cached continuation was written for the first player who reached that
  spot, so it reflects their justifications, not later players'.
*/

const crypto = require('crypto'); // hashing
const fs = require('fs'); // file reads
const path = require('path'); // paths
const { RESPONSE_SCHEMA, OUTCOME_SCHEMA, HISTORY_SCHEMA } = require('./schema.js'); // schemas included in fingerprints (ai/schema.js)

const PROMPTS = path.join(__dirname, 'prompts'); // ai/prompts folder

const read = (file) => fs.readFileSync(path.join(PROMPTS, file), 'utf8'); // read a prompt file
const fingerprint = (...parts) => { // short sha1 of parts → version ids below
  const hash = crypto.createHash('sha1'); // new hash
  for (const part of parts) hash.update(part); // add each part
  return hash.digest('hex').slice(0, 10); // first 10 hex chars
}; // end fingerprint

// Short fingerprint of everything that shapes a tree
function promptVersion() { // Tree prompt version → tree_cache key; server.js ensureGeneration/ensureAhead
  const system = read('system.md'); // system prompt
  const treeRules = system.split(/^## 10\./m)[0]; // sections before 10 only
  return fingerprint(treeRules, read('state.md'), JSON.stringify(RESPONSE_SCHEMA)); // hash rules + state.md + schema
} // end promptVersion

// Same for outcome reports
function outcomeVersion() { // Outcome prompt version → outcome_cache key
  return fingerprint(read('system.md'), read('outcome.md'), JSON.stringify(OUTCOME_SCHEMA)); // hash system + outcome.md + schema
} // end outcomeVersion

function ensureCacheTable(db) { // Create/upgrade tree_cache → called at server.js startup
  const columns = db.prepare("SELECT name FROM pragma_table_info('tree_cache')").all().map((c) => c.name); // existing columns
  if (columns.length && !columns.includes('prompt_version')) { // old table without versions
    // Table from before versioning: keep its trees as the "original" version
    db.exec(`
      BEGIN;
      ALTER TABLE tree_cache RENAME TO tree_cache_unversioned;
      CREATE TABLE tree_cache (
        country        TEXT NOT NULL,
        path_key       TEXT NOT NULL,
        prompt_version TEXT NOT NULL,
        reply          TEXT NOT NULL,
        model          TEXT,
        created_at     TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (country, path_key, prompt_version)
      );
      INSERT INTO tree_cache (country, path_key, prompt_version, reply, model, created_at)
        SELECT country, path_key, 'original', reply, model, created_at FROM tree_cache_unversioned;
      DROP TABLE tree_cache_unversioned;
      COMMIT;
    `);
  } // end if
  db.exec(`
    CREATE TABLE IF NOT EXISTS tree_cache (
      country        TEXT NOT NULL,
      path_key       TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      reply          TEXT NOT NULL,
      model          TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (country, path_key, prompt_version)
    );
  `);
} // end ensureCacheTable

// Outcome reports for every option of one cached tree (ai/generate.js),
// keyed by that tree (country, path, tree version) and the outcome prompt
// version. Like trees, they do not depend on the player, so are shared.
function ensureOutcomeCacheTable(db) { // Create outcome_cache → server.js startup
  db.exec(`
    CREATE TABLE IF NOT EXISTS outcome_cache (
      country         TEXT NOT NULL,
      path_key        TEXT NOT NULL,
      tree_version    TEXT NOT NULL,
      outcome_version TEXT NOT NULL,
      outcomes        TEXT NOT NULL,
      model           TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (country, path_key, tree_version, outcome_version)
    );
  `);
} // end ensureOutcomeCacheTable

// { outcomes, model, createdAt } or null
function getCachedOutcomes(db, country, key, treeVersion) { // Outcomes for a tree → server.js ensureOutcomes/ensureAhead, fill.js
  if (!cacheEnabled()) return null; // cache off (AI_CACHE=0)
  const row = db.prepare(`
    SELECT outcomes, model, created_at AS createdAt FROM outcome_cache
    WHERE country = ? AND path_key = ? AND tree_version = ? AND outcome_version = ?
  `).get(country, key, treeVersion, outcomeVersion()); // run with current outcomeVersion
  return row ? { outcomes: JSON.parse(row.outcomes), model: row.model, createdAt: row.createdAt } : null; // parsed or null
} // end getCachedOutcomes

function saveCachedOutcomes(db, country, key, treeVersion, outcomes, model) { // Store outcomes (first wins) → server.js ensureOutcomes, fill.js
  db.prepare(`
    INSERT INTO outcome_cache (country, path_key, tree_version, outcome_version, outcomes, model) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).run(country, key, treeVersion, outcomeVersion(), JSON.stringify(outcomes), model); // run
} // end saveCachedOutcomes

// What really happened up to a date, shown at the end of an off-history
// path. It depends only on the nation and the date, so it is shared.
function historyVersion() { // History prompt version
  return fingerprint(read('system.md'), read('history.md'), JSON.stringify(HISTORY_SCHEMA)); // hash system + history.md + schema
} // end historyVersion

function ensureHistoryCacheTable(db) { // Create history_cache → server.js startup
  db.exec(`
    CREATE TABLE IF NOT EXISTS history_cache (
      country    TEXT NOT NULL,
      date       TEXT NOT NULL,
      version    TEXT NOT NULL,
      summary    TEXT NOT NULL,
      model      TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (country, date, version)
    );
  `);
} // end ensureHistoryCacheTable

// { summary, model } or null
function getCachedHistory(db, country, date) { // History summary for nation+date → server.js historyEnd, ai/pregenerate.js
  if (!cacheEnabled()) return null; // cache off
  const row = db.prepare('SELECT summary, model FROM history_cache WHERE country = ? AND date = ? AND version = ?') // query
    .get(country, date, historyVersion()); // with current version
  return row ? { summary: JSON.parse(row.summary), model: row.model } : null; // parsed or null
} // end getCachedHistory

function saveCachedHistory(db, country, date, summary, model) { // Store history summary → server.js requestHistory, pregenerate.js
  db.prepare(`
    INSERT INTO history_cache (country, date, version, summary, model) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).run(country, date, historyVersion(), JSON.stringify(summary), model); // run
} // end saveCachedHistory

// The cache key for a path from walkTree (js/decisions.js)
function pathKey(chosen) { // Cache key "a/b/c" from walkTree path → server.js
  return chosen.map(({ record }) => record.choiceId).join('/'); // choice ids joined
} // end pathKey

function cacheEnabled() { // AI_CACHE=0 disables reads
  return process.env.AI_CACHE !== '0'; // env check
} // end cacheEnabled

// { reply, model, createdAt } for the current prompt version, or null
function getCached(db, country, key) { // Tree for a spot (current version) → server.js ensureGeneration/ensureAhead/atOffHistoryEnd, fill.js
  if (!cacheEnabled()) return null; // cache off
  const row = db.prepare(`
    SELECT reply, model, created_at AS createdAt FROM tree_cache
    WHERE country = ? AND path_key = ? AND prompt_version = ?
  `).get(country, key, promptVersion()); // run with promptVersion
  return row ? { reply: JSON.parse(row.reply), model: row.model, createdAt: row.createdAt, version: promptVersion() } : null; // parsed + version
} // end getCached

// The newest entry for a spot from an earlier prompt version, or null: a
// fallback for when the AI cannot be reached
function getOlderCached(db, country, key) { // Newest older-version tree → server.js fallback when AI fails
  if (!cacheEnabled()) return null; // cache off
  const row = db.prepare(`
    SELECT reply, model, created_at AS createdAt, prompt_version AS version FROM tree_cache
    WHERE country = ? AND path_key = ? AND prompt_version != ?
    ORDER BY created_at DESC LIMIT 1
  `).get(country, key, promptVersion()); // run
  return row ? { reply: JSON.parse(row.reply), model: row.model, createdAt: row.createdAt, version: row.version } : null; // parsed + its version
} // end getOlderCached

// Keep the first result for a spot and prompt version; later ones are ignored
function saveCached(db, country, key, reply, model) { // Store tree (first wins) → server.js generateLive, fill.js
  db.prepare(`
    INSERT INTO tree_cache (country, path_key, prompt_version, reply, model) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).run(country, key, promptVersion(), JSON.stringify(reply), model); // run
} // end saveCached

module.exports = { // exports for server.js, fill.js, pregenerate.js
  ensureCacheTable, pathKey, getCached, getOlderCached, saveCached, promptVersion, // names
  ensureOutcomeCacheTable, getCachedOutcomes, saveCachedOutcomes, outcomeVersion, // names
  ensureHistoryCacheTable, getCachedHistory, saveCachedHistory, // names
}; // end exports
