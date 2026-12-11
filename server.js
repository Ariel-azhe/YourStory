/*
  server.js

  Serves the static site and a small JSON API backed by SQLite (Node's
  built-in node:sqlite, so there are no npm dependencies). The database
  file is created at data/yourstory.db on first run. Settings such as the
  Gemini API key are read from .env (see ai/generate.js); neither .env nor
  the ai/ and data/ folders are ever served to the browser.

  There are no accounts yet: each browser generates a random user id
  (kept in localStorage) and the student types their name on the landing
  page. The API records which nation that user chose, the decision tree
  the AI has generated for them and the choices they make in it.

    GET  /api/users/:id             -> { id, name, country, selectedAt }
    PUT  /api/users/:id/country     <- { name, country }
    GET  /api/users/:id/game        -> game state (see gameState below)
    POST /api/users/:id/decisions   <- { decisionId, choiceId }
    POST /api/users/:id/generate    retry a generation that failed
    POST /api/users/:id/history     <- { rejoin } to rejoin history, else retry the summary
    (JUSTIFICATION DISABLED: POST /api/users/:id/evaluate, retry the feedback on a justification)
    POST /api/users/:id/report      retry a learning report that failed
    PUT  /api/users/:id/progress    <- { gameDate }  -> { gameDate }

  The tree grows a few layers at a time (ai/generate.js). Whenever the
  student's next decision does not exist yet (at the start of a game, or
  after choosing an option in the last generated layer) it is taken from
  the shared cache of earlier generations if that spot was generated
  before (ai/cache.js), or else generated in the background while the
  browser polls GET /game until it is done. For nations in
  PREGENERATE_AHEAD, the next layers are also generated in advance when the
  student reaches the second-to-last saved layer (see ensureAhead).

  A student who reaches the end of the saved tree without having been
  completely historical stops there, and is shown what really happened up to
  that date (offHistoryEnd); summaries are shared per nation and date.
  Continuing from there puts the student back on the historical path after
  its first REJOIN_AFTER decisions (rejoinHistory).

  The game ends after FINAL_LAYER decisions on the current path (see
  js/decisions.js): nothing further is generated, and once the last
  justification has its feedback the AI writes the student's learning report
  (requestReport, ai/prompts/report.md).
*/

const http = require('http'); // HTTP server
const fs = require('fs'); // files
const path = require('path'); // paths
const { openDatabase } = require('./lib/store.js'); // SQLite file, or Postgres via DATABASE_URL (lib/store.js)

const root = __dirname; // project folder
try { // try .env
  process.loadEnvFile(path.join(root, '.env')); // load GEMINI_API_KEY etc. into process.env
} catch { // no .env
  // No .env: the AI runs in offline mock mode
} // end try

const { COUNTRIES } = require('./js/countries.js'); // nations (countries.js)
const { STATS } = require('./js/stats.js'); // start stats (stats.js)
const { START_DATE, FINAL_LAYER, optionKey, walkTree, currentStats, offHistoryEnd, strategySummary, REJOINED, isRejoined } = require('./js/decisions.js'); // shared game logic (decisions.js)
const { generateTree, generateOutcomes, generateHistory, /* JUSTIFICATION DISABLED: evaluateJustification, */ generateReport, outcomeKey } = require('./ai/generate.js'); // AI calls (ai/generate.js)
const { fillSpot, NO_JUSTIFICATION } = require('./ai/fill.js'); // ahead filler (ai/fill.js)
const { normalise } = require('./ai/schema.js'); // tree validator (ai/schema.js)
const { // cache helpers (ai/cache.js)
  ensureCacheTable, pathKey, getCached, getOlderCached, saveCached, promptVersion, // names
  ensureOutcomeCacheTable, getCachedOutcomes, saveCachedOutcomes, // names
  ensureHistoryCacheTable, getCachedHistory, saveCachedHistory, // names
} = require('./ai/cache.js'); // end import

const port = Number(process.env.PORT) || 4173; // port (default 4173)

const types = { // content types for static files (serveStatic)
  '.html': 'text/html', // html
  '.css': 'text/css', // css
  '.svg': 'image/svg+xml', // svg
  '.js': 'text/javascript', // js
}; // end types

fs.mkdirSync(path.join(root, 'data'), { recursive: true }); // make data/ folder
const db = openDatabase(path.join(root, 'data', 'yourstory.db')); // data/yourstory.db, or in-memory SQLite kept in Postgres (lib/store.js)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    country     TEXT,
    selected_at TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS decisions (
    user_id       TEXT NOT NULL REFERENCES users (id),
    country       TEXT NOT NULL,
    decision_id   TEXT NOT NULL,
    choice_id     TEXT NOT NULL,
    justification TEXT NOT NULL DEFAULT '',
    decided_at    TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, country, decision_id)
  );

  CREATE TABLE IF NOT EXISTS progress (
    user_id     TEXT NOT NULL REFERENCES users (id),
    country     TEXT NOT NULL,
    game_date   TEXT NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, country)
  );

  -- One AI call. from_key is the option the new layers grow from
  -- ('' for the start of the game); status is pending, done or error.
  CREATE TABLE IF NOT EXISTS generations (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL REFERENCES users (id),
    country     TEXT NOT NULL,
    from_key    TEXT NOT NULL,
    status      TEXT NOT NULL,
    error       TEXT,
    model       TEXT,
    sources     TEXT,
    uncertainty TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT,
    UNIQUE (user_id, country, from_key)
  );

  -- Decision nodes the AI generated; data is the node as JSON
  CREATE TABLE IF NOT EXISTS nodes (
    user_id       TEXT NOT NULL REFERENCES users (id),
    country       TEXT NOT NULL,
    node_id       TEXT NOT NULL,
    generation_id INTEGER NOT NULL REFERENCES generations (id),
    data          TEXT NOT NULL,
    PRIMARY KEY (user_id, country, node_id)
  );

  -- A path the student left when they rejoined the historical path: the
  -- decisions they made on it, as JSON [{ node, record }], so the tree page
  -- can still show it (faded) after those layers are dropped
  -- The learning report written when the student finishes the game:
  -- status is pending, done or error; report is JSON (ai/prompts/report.md)
  CREATE TABLE IF NOT EXISTS reports (
    user_id    TEXT NOT NULL REFERENCES users (id),
    country    TEXT NOT NULL,
    status     TEXT NOT NULL,
    report     TEXT,
    model      TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, country)
  );

  CREATE TABLE IF NOT EXISTS past_paths (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users (id),
    country    TEXT NOT NULL,
    steps      TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`); // ↑ create per-student tables: users, decisions, progress, generations, nodes, reports, past_paths

ensureCacheTable(db); // tree_cache (cache.js)
ensureOutcomeCacheTable(db); // outcome_cache (cache.js)
ensureHistoryCacheTable(db); // history_cache (cache.js)

// A generation cut short by a restart will never finish
// Added to generations after the table was first made: the cache key and
// tree version the generation's tree belongs to, and the outcome reports for
// every option in it (ai/generate.js) as JSON, with their status (pending,
// done or error)
const generationColumns = db.prepare("SELECT name FROM pragma_table_info('generations')").all().map((c) => c.name); // existing generations columns
for (const name of ['path_key', 'tree_version', 'outcomes', 'outcomes_status', 'outcomes_error', 'outcomes_model']) { // columns added later
  if (!generationColumns.includes(name)) db.exec(`ALTER TABLE generations ADD COLUMN ${name} TEXT`); // add if missing (migration)
} // end loop

// Added to decisions: the AI's feedback on the justification (JSON, see
// ai/prompts/evaluate.md), its status (pending, done or error) and model
const decisionColumns = db.prepare("SELECT name FROM pragma_table_info('decisions')").all().map((c) => c.name); // existing decisions columns
for (const name of ['evaluation', 'evaluation_status', 'evaluation_model']) { // feedback columns
  if (!decisionColumns.includes(name)) db.exec(`ALTER TABLE decisions ADD COLUMN ${name} TEXT`); // add if missing
} // end loop
db.restore(); // with Postgres: load its rows now that every table exists, then mirror writes (lib/store.js)

db.exec(`UPDATE decisions SET evaluation_status = 'error' WHERE evaluation_status = 'pending'`); // restart killed pending feedback → error (retry offered)

db.exec(`UPDATE generations SET status = 'error' WHERE status = 'pending'`); // restart killed pending trees → error
db.exec(`UPDATE reports SET status = 'error' WHERE status = 'pending'`); // restart killed pending reports → error
db.exec(`UPDATE generations SET outcomes_status = 'error' WHERE outcomes_status = 'pending'`); // restart killed pending outcomes → error
// Failure reasons are no longer stored (they live in the server log and
// data/ai-log/); clear any kept from before
db.exec('UPDATE generations SET error = NULL, outcomes_error = NULL WHERE error IS NOT NULL OR outcomes_error IS NOT NULL'); // clear old stored errors

const getUser = db.prepare('SELECT id, name, country, selected_at AS selectedAt FROM users WHERE id = ?'); // user row → GET /api/users/:id
const saveSelection = db.prepare(`
  INSERT INTO users (id, name, country, selected_at) VALUES (?, ?, ?, datetime('now'))
  ON CONFLICT (id) DO UPDATE SET
    name = excluded.name,
    country = excluded.country,
    selected_at = excluded.selected_at
`); // ↑ upsert name + country → PUT /country

const listDecisions = db.prepare(`
  SELECT decision_id AS decisionId, choice_id AS choiceId, justification, decided_at AS decidedAt,
    evaluation, evaluation_status AS evaluationStatus, evaluation_model AS evaluationModel
  FROM decisions WHERE user_id = ? AND country = ? ORDER BY decided_at, rowid
`); // ↑ student's decisions in order → walkTree input everywhere
const saveDecision = db.prepare(`
  INSERT INTO decisions (user_id, country, decision_id, choice_id, justification) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT DO NOTHING
`); // ↑ insert decision (no overwrite) → POST /decisions, rejoinHistory

const getProgress = db.prepare('SELECT game_date AS gameDate FROM progress WHERE user_id = ? AND country = ?'); // clock date → currentDate
const saveProgress = db.prepare(`
  INSERT INTO progress (user_id, country, game_date) VALUES (?, ?, ?)
  ON CONFLICT (user_id, country) DO UPDATE SET
    game_date = excluded.game_date,
    updated_at = excluded.updated_at
`); // ↑ upsert clock date → PUT /progress

const listNodes = db.prepare('SELECT data, generation_id AS generationId FROM nodes WHERE user_id = ? AND country = ? ORDER BY rowid'); // student's tree nodes → loadNodes
const insertNode = db.prepare('INSERT INTO nodes (user_id, country, node_id, generation_id, data) VALUES (?, ?, ?, ?, ?)'); // insert node → saveTree
const listGenerations = db.prepare(`
  SELECT id, from_key AS fromKey, status, error, model, sources, uncertainty, path_key AS pathKey,
    tree_version AS treeVersion, outcomes, outcomes_status AS outcomesStatus, outcomes_error AS outcomesError,
    outcomes_model AS outcomesModel
  FROM generations WHERE user_id = ? AND country = ? ORDER BY id
`); // ↑ student's generations → ensureOutcomes, gameState, ensureAhead
const setGenerationTree = db.prepare('UPDATE generations SET path_key = ?, tree_version = ? WHERE id = ?'); // link generation to cache key + version
const setOutcomesPending = db.prepare(`UPDATE generations SET outcomes_status = 'pending', outcomes_error = NULL WHERE id = ?`); // outcomes → pending
const saveOutcomes = db.prepare(`UPDATE generations SET outcomes = ?, outcomes_model = ?, outcomes_status = 'done' WHERE id = ?`); // outcomes → done
const failOutcomes = db.prepare(`UPDATE generations SET outcomes_status = 'error', outcomes_error = ? WHERE id = ?`); // outcomes → error
const getGeneration = db.prepare('SELECT id, status FROM generations WHERE user_id = ? AND country = ? AND from_key = ?'); // generation for a spot → ensureGeneration
const startGeneration = db.prepare(`INSERT INTO generations (user_id, country, from_key, status) VALUES (?, ?, ?, 'pending')`); // new pending generation
const finishGeneration = db.prepare(`
  UPDATE generations SET status = 'done', model = ?, sources = ?, uncertainty = ?, finished_at = datetime('now') WHERE id = ?
`); // ↑ generation → done
const failGeneration = db.prepare(`UPDATE generations SET status = 'error', error = ?, finished_at = datetime('now') WHERE id = ?`); // generation → error
const deleteFailedGeneration = db.prepare(`DELETE FROM generations WHERE user_id = ? AND country = ? AND from_key = ? AND status = 'error'`); // drop failed one → POST /generate retry

/* JUSTIFICATION DISABLED: tutor feedback statements + evaluateDecision
const setEvaluationPending = db.prepare(`
  UPDATE decisions SET evaluation_status = 'pending' WHERE user_id = ? AND country = ? AND decision_id = ?
`); // ↑ feedback → pending (evaluateDecision)
const saveEvaluation = db.prepare(`
  UPDATE decisions SET evaluation = ?, evaluation_model = ?, evaluation_status = 'done' WHERE user_id = ? AND country = ? AND decision_id = ?
`); // ↑ feedback → done with JSON (evaluateDecision)
const failEvaluation = db.prepare(`
  UPDATE decisions SET evaluation_status = 'error' WHERE user_id = ? AND country = ? AND decision_id = ?
`); // ↑ feedback → error (evaluateDecision)

// Ask the AI for feedback on the justification of a decision on the
// student's current path, in the background; the browser polls GET /game
// until it is done (it takes a few seconds)
function evaluateDecision(id, country, decisionId) { // AI feedback on one justification, in background → after POST /decisions and POST /evaluate
  const nodes = loadNodes(id, country); // tree (loadNodes)
  const made = listDecisions.all(id, country); // decisions (listDecisions)
  const chosen = walkTree(nodes, made).path; // current path (walkTree, decisions.js)
  const at = chosen.findIndex((c) => c.node.id === decisionId); // position of this decision
  if (at < 0) return; // not on path → stop
  const { node, option, record } = chosen[at]; // its node/option/justification
  if (!record.justification) return; // justifications are optional: nothing to grade
  setEvaluationPending.run(id, country, decisionId); // status → pending (setEvaluationPending)
  const stats = currentStats(startingStats(country), nodes, made.slice(0, at)); // stats before this choice (currentStats + startingStats)
  evaluateJustification( // AI call (evaluateJustification, ai/generate.js)
    { country: COUNTRIES.find((c) => c.id === country), stats, node, option, justification: record.justification }, // nation, stats, decision, choice, justification
    { logName: `evaluate-${id}-${decisionId}` }, // log file name
  ) // end call
    .then(({ evaluation, model }) => saveEvaluation.run(JSON.stringify(evaluation), model, id, country, decisionId)) // save JSON → done (saveEvaluation); shown by game.js feedbackCard
    .catch((err) => { // failed
      console.error(`Evaluation of ${decisionId} for ${id} failed: ${err.message}`); // log
      failEvaluation.run(id, country, decisionId); // status → error (failEvaluation)
    }) // end catch
    .finally(() => requestReport(id, country)); // then maybe write the report (requestReport)
} // end evaluateDecision
*/

const getReport = db.prepare('SELECT status, report, model FROM reports WHERE user_id = ? AND country = ?'); // report row
const startReport = db.prepare(`INSERT INTO reports (user_id, country, status) VALUES (?, ?, 'pending')`); // new pending report
const saveReport = db.prepare(`UPDATE reports SET status = 'done', report = ?, model = ? WHERE user_id = ? AND country = ?`); // report → done
const failReport = db.prepare(`UPDATE reports SET status = 'error' WHERE user_id = ? AND country = ?`); // report → error
const deleteReport = db.prepare('DELETE FROM reports WHERE user_id = ? AND country = ?'); // delete report → POST /report retry

const isFinished = (nodes, made) => walkTree(nodes, made).path.length >= FINAL_LAYER; // 6+ decisions on path (FINAL_LAYER)?

// Write the learning report once the student has finished the game and
// every justification on their path has its feedback (or failed to get it)
function requestReport(id, country) { // Write learning report when finished and grading done → evaluateDecision, reportState
  const nodes = loadNodes(id, country); // tree
  const made = listDecisions.all(id, country); // decisions
  if (!isFinished(nodes, made) /* JUSTIFICATION DISABLED: || made.some((m) => m.evaluationStatus === 'pending') */) return; // not finished → wait
  const gens = listGenerations.all(id, country); // generations (outcome reports hold the strategy ratings)
  if (made.some((m) => outcomeFor(m, nodes, gens).outcomeStatus === 'pending')) return; // ratings still being written → wait
  if (getReport.get(id, country)) return; // already started/done → stop
  startReport.run(id, country); // mark pending (one at a time)

  const pastPaths = listPastPaths.all(id, country).map((row) => JSON.parse(row.steps)); // abandoned paths (past_paths)
  const earlier = pastPaths.flat() // their steps…
    .filter(({ record }) => !isRejoined(record)) // …minus the choices filled in on rejoining (isRejoined, decisions.js)
    .map(({ node, record }) => ({ node, option: node.options.find((o) => o.id === record.choiceId), record, earlier: true })); // …with option + earlier flag
  const current = walkTree(nodes, made).path // current path (walkTree)…
    .filter(({ record }) => !isRejoined(record)) // not the choices filled in on rejoining
    .map(({ node, option, record }) => ({ node, option, record: { ...record, strategy: outcomeFor(record, nodes, gens).strategy }, earlier: false })); // …as steps, with strategy (outcomeFor)
  const steps = [...earlier, ...current].filter((s) => s.option); // all steps with an option
  const start = startingStats(country); // start stats
  generateReport({ // AI call (generateReport, ai/generate.js)
    country: COUNTRIES.find((c) => c.id === country), // nation
    startStats: start, // start stats
    finalStats: currentStats(start, nodes, made), // final stats (currentStats)
    steps, // decisions
    strategy: strategySummary(current.map((s) => s.record), pastPaths), // game's own strategy score/rank (strategySummary, decisions.js)
  }, { logName: `report-${id}-${country}` }) // log file
    .then(({ report, model }) => saveReport.run(JSON.stringify(report), model, id, country)) // save → done
    .catch((err) => { // failed
      console.error(`Learning report for ${id} failed: ${err.message}`); // log
      failReport.run(id, country); // → error
    }); // end catch
} // end requestReport

function currentDate(id, country) { // Student's clock date (progress table) or START_DATE
  const row = getProgress.get(id, country); // row
  return row ? row.gameDate : START_DATE; // date
} // end currentDate

function loadNodes(id, country) { // Student's tree nodes (parsed JSON + generationId)
  return listNodes.all(id, country).map((row) => ({ ...JSON.parse(row.data), generationId: row.generationId })); // parse each row
} // end loadNodes

function startingStats(country) { // Nation's start stats = home territory's STATS
  const home = COUNTRIES.find((c) => c.id === country).territories[0]; // home territory (COUNTRIES)
  return { ...STATS[home] }; // copy (stats.js)
} // end startingStats

// Where the tree has to grow from next: '' at the start, else the option
// the student chose last. Null when the next decision already exists.
function frontier(nodes, made) { // Where the tree must grow next → ensureGeneration, gameState
  const { path: chosen, next } = walkTree(nodes, made); // walk path (walkTree)
  if (next) return null; // next exists → nothing to grow
  if (chosen.length === 0) return { fromKey: '', chosen }; // start of game
  const last = chosen[chosen.length - 1]; // last choice
  return { fromKey: optionKey(last.node, last.record.choiceId), chosen }; // grow from "lastNode:option" (optionKey)
} // end frontier

// Store a finished generation's nodes for the student
function saveTree(id, country, genId, tree) { // Store generated nodes + mark generation done (one transaction)
  db.exec('BEGIN'); // start transaction
  try { // try
    for (const node of tree.nodes) insertNode.run(id, country, node.id, genId, JSON.stringify(node)); // insert each node (insertNode)
    finishGeneration.run(tree.model, JSON.stringify(tree.sources), tree.uncertainty, genId); // generation → done (finishGeneration)
    db.exec('COMMIT'); // commit
  } catch (err) { // failed
    db.exec('ROLLBACK'); // undo all
    throw err; // rethrow
  } // end try
} // end saveTree

// Give the student their next decision if it is missing: from the
// shared cache (ai/cache.js) when this spot was generated before, else by
// starting an AI generation in the background, unless one is already
// running (or has failed) for that spot
function ensureGeneration(id, country) { // Make sure the next decision exists → after POST /decisions, POST /generate, ensureAhead
  const nodes = loadNodes(id, country); // tree
  const made = listDecisions.all(id, country); // decisions
  const spot = frontier(nodes, made); // where to grow (frontier)
  if (!spot || getGeneration.get(id, country, spot.fromKey)) return; // nothing to grow, or already generating/failed here → stop
  if (spot.chosen.length >= FINAL_LAYER) return; // the end of the game

  // An off-history path stops at the end of what is saved
  if (atOffHistoryEnd(id, country, nodes, made)) return; // off-history end → stop (atOffHistoryEnd)

  const genId = Number(startGeneration.run(id, country, spot.fromKey).lastInsertRowid); // new pending generation row (UNIQUE per spot)
  const gameDate = currentDate(id, country); // clock date
  const options = { // normalise options
    prefix: `g${genId}-`, // unique node id prefix
    rootParentKey: spot.fromKey || null, // first new node's parent
    logName: `${id.slice(0, 8)}-${country}-g${genId}`, // log name
  }; // end options
  const key = pathKey(spot.chosen); // cache key "a/b/c" (pathKey, cache.js)

  // Use a saved tree; true if it worked
  const useCached = (cached, label) => { // install a cached tree; true on success
    if (!cached) return false; // nothing cached
    try { // try
      const tree = normalise(cached.reply, { ...options, minDate: gameDate }); // validate + prefix (normalise, schema.js)
      saveTree(id, country, genId, { ...tree, model: `${cached.model}, ${label} on ${cached.createdAt.slice(0, 10)}` }); // store nodes (saveTree)
      setGenerationTree.run(key, cached.version, genId); // link to cache key/version
      console.log(`Generation ${genId} for ${country}: ${tree.nodes.length} decisions (from cache, ${label})`); // log
      ensureOutcomes(id, country, genId, true); // outcome reports (ensureOutcomes)
      return true; // ok
    } catch (err) { // bad cached tree
      console.error(`Cached tree for ${country} "${key}" is unusable (${err.message})`); // log
      return false; // not used
    } // end try
  }; // end useCached
  // A saved continuation was written for one particular tree, so it only
  // fits a student whose tree has that same version
  const version = promptVersion(); // current prompt version (promptVersion, cache.js)
  const last = spot.chosen[spot.chosen.length - 1]; // last chosen step
  const parentVersion = last // version of the tree the student is in…
    ? (listGenerations.all(id, country).find((g) => g.id === last.node.generationId) || {}).treeVersion // …from its generation
    : null; // start → none
  const fits = (cached) => cached && (!last || cached.version === parentVersion); // cached tree fits only the same version chain
  if (fits(getCached(db, country, key)) && useCached(getCached(db, country, key), 'pre-generated')) return; // cached → use it and stop (getCached)

  const generateLive = () => { // ask the AI now
    const state = { // state for the prompt
      country: COUNTRIES.find((c) => c.id === country), // nation
      gameDate, // clock date
      stats: currentStats(startingStats(country), nodes, made), // current stats
      path: spot.chosen, // path with justifications
    }; // end state
    generateTree(state, options).then((tree) => { // AI call (generateTree, ai/generate.js)
      saveTree(id, country, genId, tree); // store nodes (saveTree)
      const inChain = !last || parentVersion === version; // still on the current version chain?
      setGenerationTree.run(key, tree.mock ? 'mock' : inChain ? version : `${parentVersion}-branch`, genId); // record key + version
      if (!tree.mock && inChain) saveCached(db, country, key, tree.reply, tree.model); // add to shared cache (saveCached)
      console.log(`Generation ${genId} for ${country}: ${tree.nodes.length} decisions (${tree.model})`); // log
      ensureOutcomes(id, country, genId, true); // outcome reports (ensureOutcomes)
    }).catch((err) => { // failed
      // The reason stays in the server log and data/ai-log/, not the game
      console.error(`Generation ${genId} for ${country} failed: ${err.message}`); // log
      // Rather than leave the student stuck, fall back to a tree made with an
      // earlier version of the prompt, if this spot has one
      const older = getOlderCached(db, country, key); // older-version cached tree? (getOlderCached)
      if (fits(older) && useCached(older, 'pre-generated with an earlier prompt')) return; // use it as fallback
      failGeneration.run(null, genId); // else generation → error (UI shows Try again)
    }); // end catch
  }; // end generateLive

  // Already being generated ahead: wait for it rather than pay for it twice.
  // Only queued: this student needs it now, so generate it straight away.
  const jobKey = aheadKey(country, version, key); // queue key for this spot
  dropQueuedAhead(jobKey); // remove from ahead queue (dropQueuedAhead)
  if (aheadRunning && aheadRunning.jobKey === jobKey) { // already being made ahead
    aheadRunning.treeReady.then(() => { // wait for it (runAheadQueue's treeReady)
      if (!useCached(getCached(db, country, key), 'pre-generated')) generateLive(); // then use cache or go live
    }); // end then
    return; // stop
  } // end if
  generateLive(); // generate now
} // end ensureGeneration

// ---------- Generating ahead ----------

// Nations whose next layers are made in advance. Each trigger costs up to
// two AI calls (a tree and its outcome reports) per option ending a branch.
const PREGENERATE_AHEAD = new Set(['austria-hungary']); // nations that pre-generate ahead
const AHEAD_RETRY_MS = 10 * 60 * 1000; // wait before retrying a failed spot

const aheadKey = (country, version, key) => `${country}|${version}|${key}`; // unique job key: nation|version|path
const aheadQueue = []; // jobs waiting: {jobKey, country, key, state}
const aheadFailedAt = new Map(); // jobKey → last failure time
let aheadRunning = null; // { jobKey, treeReady } while a spot is being filled

function dropQueuedAhead(jobKey) { // Remove a job from the queue → ensureGeneration
  const index = aheadQueue.findIndex((job) => job.jobKey === jobKey); // find it
  if (index >= 0) aheadQueue.splice(index, 1); // remove
} // end dropQueuedAhead

// One spot at a time: the free tier allows few requests, and a queued spot a
// student reaches first is simply taken out of the queue (ensureGeneration)
async function runAheadQueue() { // Work through the ahead queue one job at a time
  if (aheadRunning) return; // busy → wait
  const job = aheadQueue.shift(); // next job
  if (!job) return; // none
  let markReady; // resolver for treeReady
  aheadRunning = { jobKey: job.jobKey, treeReady: new Promise((resolve) => { markReady = resolve; }) }; // mark running; ensureGeneration may await treeReady
  try { // try
    await fillSpot(db, job.country, job.key, job.state, { onTree: markReady }); // tree + outcomes into cache (fillSpot, ai/fill.js); onTree resolves treeReady
  } catch (err) { // failed
    aheadFailedAt.set(job.jobKey, Date.now()); // remember failure time
    console.error(`Generating ahead for ${job.country.id} "${job.key}" failed: ${err.message}`); // log
  } // end try
  markReady(); // resolve anyway
  aheadRunning = null; // not running
  runAheadQueue(); // next job
} // end runAheadQueue

// When the student's next decision is on the second-to-last saved layer,
// queue the layers after every option that ends a branch below it, so
// whichever they pick is ready when they get there. The results go in the
// shared cache. Their own justifications feed in, except for the choices
// they have not made yet.
function ensureAhead(id, country) { // Queue the layers after the student's next one or two choices → after POST /decisions
  if (!PREGENERATE_AHEAD.has(country) || process.env.AI_CACHE === '0') return; // nation not enabled / cache off → stop
  if (!process.env.GEMINI_API_KEY || process.env.AI_MOCK === '1') return; // no key or mock → stop

  const nodes = loadNodes(id, country); // tree
  const made = listDecisions.all(id, country); // decisions
  const { next } = walkTree(nodes, made); // next decision (walkTree)
  if (!next) return; // none → stop
  const version = promptVersion(); // current prompt version
  const gen = listGenerations.all(id, country).find((g) => g.id === next.generationId); // its generation
  if (!gen || gen.treeVersion !== version) return; // a game on an older tree

  const childOf = (node, option) => nodes.find((n) => n.parentKey === optionKey(node, option.id)); // child decision under an option (parentKey = optionKey)
  const children = next.options.map((o) => childOf(next, o)).filter(Boolean); // next's child decisions
  if (children.length === 0) return; // the last layer, not the second-to-last
  if (children.some((c) => c.options.some((o) => childOf(c, o)))) return; // more than one layer still to go

  const choice = (node, option) => ({ decisionId: node.id, choiceId: option.id, justification: NO_JUSTIFICATION }); // option → planned choice record (NO_JUSTIFICATION, fill.js)
  const ends = next.options.flatMap((o) => { // every branch end ≤2 choices ahead
    const child = childOf(next, o); // child of this option
    return child // has child…
      ? child.options.map((co) => ({ leaf: child, choices: [choice(next, o), choice(child, co)] })) // …each child option is an end
      : [{ leaf: next, choices: [choice(next, o)] }]; // …else this option is an end
  }); // end flatMap
  const start = startingStats(country); // start stats
  const nation = COUNTRIES.find((c) => c.id === country); // nation
  for (const { leaf, choices } of ends) { // each end
    const planned = [...made, ...choices]; // planned choices
    const chosen = walkTree(nodes, planned).path; // planned path
    if (offHistoryEnd(nodes, planned)) continue; // off-history paths stop at the end of what is saved
    if (chosen.length >= FINAL_LAYER) continue; // the game ends there
    const key = pathKey(chosen); // cache key
    const jobKey = aheadKey(country, version, key); // job key
    if (getCached(db, country, key) && getCachedOutcomes(db, country, key, version)) continue; // already cached → skip
    if (aheadQueue.some((job) => job.jobKey === jobKey) || (aheadRunning && aheadRunning.jobKey === jobKey)) continue; // already queued/running → skip
    if (Date.now() - (aheadFailedAt.get(jobKey) || 0) < AHEAD_RETRY_MS) continue; // failed recently → skip
    aheadQueue.push({ // queue job
      jobKey, // key
      country: nation, // nation
      key, // path key
      state: { country: nation, gameDate: leaf.date, stats: currentStats(start, nodes, planned), path: chosen }, // prompt state for that spot
    }); // end push
  } // end loop
  runAheadQueue(); // start working (runAheadQueue)
} // end ensureAhead

// The choice ending an off-history path, if nothing further is saved for it
function atOffHistoryEnd(id, country, nodes, made) { // Last choice of an off-history path with nothing saved after it, else null → ensureGeneration, historyEnd, rejoinHistory
  if (isFinished(nodes, made)) return null; // the end of the game comes first
  const last = offHistoryEnd(nodes, made); // off-history end? (offHistoryEnd, decisions.js)
  if (!last) return null; // no
  const saved = getCached(db, country, pathKey(walkTree(nodes, made).path)); // cached continuation?
  const gen = listGenerations.all(id, country).find((g) => g.id === last.node.generationId); // its generation
  return saved && gen && saved.version === gen.treeVersion ? null : last; // continuation fits version → keep playing; else stop here
} // end atOffHistoryEnd

const historyRunning = new Set(); // "<country>|<date>" being written now
const historyFailed = new Set(); // ...and those that failed, until retried

// What really happened up to a date: normally pre-generated, else written on
// the spot. Resolves nothing; the next check of the game finds it in the cache.
function requestHistory(country, date) { // Write a history summary in background → historyEnd
  const key = `${country}|${date}`; // key
  if (historyRunning.has(key) || historyFailed.has(key)) return; // already running/failed → skip
  historyRunning.add(key); // mark running
  generateHistory(COUNTRIES.find((c) => c.id === country), [date], { logName: `history-${country}-${date}`, patient: true }) // AI call (generateHistory, ai/generate.js)
    .then(({ summaries, model, mock }) => { // done
      if (mock) mockHistory.set(key, { summary: summaries[date], model }); // mock → memory only
      else saveCachedHistory(db, country, date, summaries[date], model); // real → history_cache (saveCachedHistory)
    }) // end then
    .catch((err) => { // failed
      console.error(`History for ${country} ${date} failed: ${err.message}`); // log
      historyFailed.add(key); // mark failed (until POST /history retry)
    }) // end catch
    .finally(() => historyRunning.delete(key)); // not running
} // end requestHistory
const mockHistory = new Map(); // mock summaries are never saved to the cache

function historyEnd(id, country, nodes, made) { // "What really happened" state for gameState
  const last = atOffHistoryEnd(id, country, nodes, made); // off-history end? (atOffHistoryEnd)
  if (!last) return null; // no → null
  const date = last.node.date; // date reached
  const rejoin = historicalPath(nodes); // historical path (historicalPath)
  const rejoinDate = rejoin ? rejoin[rejoin.length - 1].node.date : null; // date student rejoins at
  const found = getCachedHistory(db, country, date) || mockHistory.get(`${country}|${date}`); // summary cached?
  if (found) return { date, rejoinDate, status: 'done', summary: found.summary, model: found.model }; // yes → done
  requestHistory(country, date); // no → start writing it (requestHistory)
  return { date, rejoinDate, status: historyFailed.has(`${country}|${date}`) ? 'error' : 'pending', summary: null, model: null }; // pending or error
} // end historyEnd

// The historical choice at each of the first REJOIN_AFTER decisions of the
// opening tree, as [{ node, option }], or null if it is not marked that far
const REJOIN_AFTER = 3;

function historicalPath(nodes) { // Historical choices for the first REJOIN_AFTER decisions, or null
  const path = []; // result
  let node = nodes.find((n) => n.parentKey === null); // root decision
  while (node && path.length < REJOIN_AFTER) { // walk down
    const option = node.options.find((o) => o.historical === true); // its historical option
    if (!option) return null; // none marked → null
    path.push({ node, option }); // add
    node = nodes.find((n) => n.parentKey === optionKey(node, option.id)); // its child
  } // end loop
  return path.length === REJOIN_AFTER ? path : null; // full length or null
} // end historicalPath

const savePastPath = db.prepare('INSERT INTO past_paths (user_id, country, steps) VALUES (?, ?, ?)'); // save abandoned path
const listPastPaths = db.prepare('SELECT steps FROM past_paths WHERE user_id = ? AND country = ? ORDER BY id'); // abandoned paths → gameState, requestReport
const clearDecisions = db.prepare('DELETE FROM decisions WHERE user_id = ? AND country = ?'); // delete decisions
const listLaterGenerations = db.prepare(`SELECT id FROM generations WHERE user_id = ? AND country = ? AND from_key != ''`); // later generations
const deleteGeneration = db.prepare('DELETE FROM generations WHERE id = ?'); // delete generation
const deleteGenerationNodes = db.prepare('DELETE FROM nodes WHERE generation_id = ?'); // delete its nodes
const setProgress = db.prepare(`
  INSERT INTO progress (user_id, country, game_date) VALUES (?, ?, ?)
  ON CONFLICT (user_id, country) DO UPDATE SET game_date = excluded.game_date, updated_at = datetime('now')
`); // ↑ set clock date

// Put an off-history student back on the historical path: the path they
// leave is kept in past_paths (shown faded on the tree), their choices
// become the historical ones for the first REJOIN_AFTER decisions, the later
// layers they played are dropped, and the clock goes back to the last of
// those decisions. The next layers then come from the saved historical branch.
function rejoinHistory(id, country) { // Put an off-history student back on history → POST /history {rejoin: true}
  const nodes = loadNodes(id, country); // tree
  if (!atOffHistoryEnd(id, country, nodes, listDecisions.all(id, country))) return false; // must be at an off-history end
  const path = historicalPath(nodes); // historical choices (historicalPath)
  if (!path) return false; // none → can't rejoin
  const gens = listGenerations.all(id, country); // generations, for the strategy ratings
  const left = walkTree(nodes, listDecisions.all(id, country)).path.map(({ node, record }) => { // path being left (walkTree)…
    const { generationId, ...decision } = node; // …without generationId
    // keep the strategy rating: its generation is deleted below (strategySummary still counts it)
    return { node: decision, record: { ...record, strategy: outcomeFor(record, nodes, gens).strategy || null } }; // step
  }); // end map
  db.exec('BEGIN'); // start transaction
  try { // try
    savePastPath.run(id, country, JSON.stringify(left)); // keep old path (past_paths; tree.js shows it faded)
    clearDecisions.run(id, country); // clear decisions
    for (const { node, option } of path) saveDecision.run(id, country, node.id, option.id, REJOINED); // insert historical choices with "(Rejoined…)" justification
    for (const { id: genId } of listLaterGenerations.all(id, country)) { // each later generation
      deleteGenerationNodes.run(genId); // delete its nodes
      deleteGeneration.run(genId); // delete it
    } // end loop
    setProgress.run(id, country, path[path.length - 1].node.date); // clock → last historical decision's date
    db.exec('COMMIT'); // commit
  } catch (err) { // failed
    db.exec('ROLLBACK'); // undo
    throw err; // rethrow
  } // end try
  return true; // done
} // end rejoinHistory

// Give a generation the outcome reports of every option in its tree: from
// the shared outcome cache when this tree has them, else (if `allowLive`)
// by asking the AI in the background. They depend only on the tree, not on
// the student, so they are shared and can be pre-generated (ai/pregenerate.js).
function ensureOutcomes(id, country, genId, allowLive) { // Fill a generation's outcome reports (cache, else AI) → ensureGeneration, gameState
  const gen = listGenerations.all(id, country).find((g) => g.id === genId); // the generation
  if (!gen || gen.status !== 'done' || gen.outcomes || gen.outcomesStatus === 'pending' || gen.pathKey == null) return;

  const cached = getCachedOutcomes(db, country, gen.pathKey, gen.treeVersion); // cached? (getCachedOutcomes)
  if (cached) { // yes
    saveOutcomes.run(JSON.stringify(cached.outcomes), `${cached.model}, pre-generated on ${cached.createdAt.slice(0, 10)}`, genId); // copy into generation (saveOutcomes)
    return; // stop
  } // end if
  if (!allowLive) return; // no live calls → stop
  // Being written ahead right now: the next check finds them in the cache
  if (aheadRunning && aheadRunning.jobKey === aheadKey(country, gen.treeVersion, gen.pathKey)) return;

  // The tree, and the choices and attributes it grew from
  const nodes = loadNodes(id, country); // tree
  const treeNodes = nodes.filter((n) => n.generationId === genId); // this generation's nodes
  const made = listDecisions.all(id, country); // decisions
  const chosen = walkTree(nodes, made).path; // path (walkTree)
  const before = gen.fromKey ? chosen.findIndex((c) => optionKey(c.node, c.record.choiceId) === gen.fromKey) + 1 : 0; // choices before this tree
  const earlier = made.slice(0, before); // those decisions

  setOutcomesPending.run(genId); // outcomes → pending
  generateOutcomes({ // AI call (generateOutcomes, ai/generate.js)
    country: COUNTRIES.find((c) => c.id === country), // nation
    path: chosen.slice(0, before), // path before tree
    stats: currentStats(startingStats(country), nodes, earlier), // stats at its start
    nodes: treeNodes, // tree nodes
  }, { logName: `${id.slice(0, 8)}-${country}-g${genId}-outcomes` }).then(({ outcomes, model, mock }) => {
    saveOutcomes.run(JSON.stringify(outcomes), model, genId); // save (saveOutcomes)
    if (!mock && gen.treeVersion !== 'mock') saveCachedOutcomes(db, country, gen.pathKey, gen.treeVersion, outcomes, model); // share (saveCachedOutcomes)
    console.log(`Outcomes for generation ${genId} (${country}): ${Object.keys(outcomes).length} reports (${model})`); // log
  }).catch((err) => { // failed
    console.error(`Outcomes for generation ${genId} (${country}) failed: ${err.message}`); // log
    failOutcomes.run(null, genId); // → error
  }); // end catch
} // end ensureOutcomes

// How a choice compares with the other options of its decision, by the AI's
// strategy ratings (1-5) in the outcome reports: 100 points for the best
// option on offer, less the further below it the choice was rated (a 1 scores
// 0), so a near miss still earns most of the points. Null without ratings.
function strategyOf(node, option, outcomes) { // → outcomeFor; summed by strategySummary (decisions.js)
  const rated = node.options.map((o) => ({ o, s: (outcomes[outcomeKey(node, o)] || {}).strategy })); // each option's rating
  if (rated.some((r) => !r.s)) return null; // a report without a rating (made before ratings)
  const ratings = rated.map((r) => r.s.rating); // 1-5 each
  const top = Math.max(...ratings); // best on offer
  const mine = rated.find((r) => r.o.id === option.id).s; // the chosen option's rating
  const best = rated.filter((r) => r.s.rating === top); // the best option(s)
  return { // → game.js strategyCard, tree.js best markers
    rating: mine.rating, // chosen option's rating
    reason: mine.reason, // why
    points: top === 1 ? 100 : Math.round((100 * (mine.rating - 1)) / (top - 1)), // 0-100, relative to the best
    best: best.map((r) => r.o.id), // ids of the best option(s)
    bestTitle: best.map((r) => r.o.title).join(' / '), // their titles
    bestReason: best[0].s.reason, // why the best one is best
  }; // end strategy
} // end strategyOf

// The outcome report for a choice, with its status (pending, done or error)
function outcomeFor(m, nodes, gens) { // Outcome report + status for one decision → gameState made[]
  const node = nodes.find((n) => n.id === m.decisionId); // its node
  const gen = node && gens.find((g) => g.id === node.generationId); // its generation
  if (!gen || gen.pathKey == null) return { outcomeStatus: 'error' }; // e.g. a tree made before outcome reports
  const option = node.options.find((o) => o.id === m.choiceId); // chosen option
  if (gen.outcomes) { // outcomes present
    const outcomes = JSON.parse(gen.outcomes); // every option's report in this tree
    const outcome = outcomes[outcomeKey(node, option)]; // look up by outcomeKey
    return outcome // found…
      ? { outcome, outcomeStatus: 'done', outcomeModel: gen.outcomesModel, strategy: strategyOf(node, option, outcomes) } // …done, with strategy
      : { outcomeStatus: 'error' }; // …missing → error
  } // end if
  return { outcomeStatus: gen.outcomesStatus || 'pending' }; // pending/error
} // end outcomeFor

// Everything the map and tree pages need:
//   gameDate, nodes, made (each with its outcome report and outcomeStatus,
//     and the feedback on its justification: evaluation, evaluationStatus),
//   stats (current attributes),
//   generating (true while the next decision is being made),
//   error (true if the last attempt to make it failed),
//   historyEnd (what really happened, if an off-history path has ended, or null),
//   finished (the student has made FINAL_LAYER decisions), report (their
//     learning report: { status, report, model }, or null),
//   generations ({ [id]: { model, sources, uncertainty } } for finished ones)
function reportState(id, country) { // Report state for gameState (+ trigger if due)
  requestReport(id, country); // e.g. after a restart cut one short
  const row = getReport.get(id, country); // row
  return row ? { status: row.status, report: row.report ? JSON.parse(row.report) : null, model: row.model } : null; // parsed or null
} // end reportState

const OUTCOME_RETRY_MS = 2 * 60 * 1000; // wait between retries of failed outcome reports
const outcomeTriedAt = new Map(); // generation id → last retry time (empty after a restart)

function gameState(id, country) { // Full game state → GET /game, POST responses; read by game.js setGame, tree.js
  // Pick up outcome reports for trees that lack them: from the cache, or
  // from the AI for a tree that has never asked. Failed ones are asked again
  // every OUTCOME_RETRY_MS (they hold the strategy ratings the score needs),
  // and at once after a restart, which marks calls cut short as failed.
  for (const g of listGenerations.all(id, country)) { // each generation
    const retry = g.outcomesStatus === 'error' && Date.now() - (outcomeTriedAt.get(g.id) || 0) > OUTCOME_RETRY_MS; // failed, due a retry?
    if (retry) outcomeTriedAt.set(g.id, Date.now()); // remember this attempt
    if (g.status === 'done' && !g.outcomes) ensureOutcomes(id, country, g.id, !g.outcomesStatus || retry); // fill missing outcomes (ensureOutcomes)
  } // end loop
  const nodes = loadNodes(id, country); // tree
  const made = listDecisions.all(id, country); // decisions
  const gens = listGenerations.all(id, country); // generations
  const spot = frontier(nodes, made); // where tree grows (frontier)
  const current = spot && gens.find((g) => g.fromKey === spot.fromKey); // its generation
  return { // state object
    gameDate: currentDate(id, country), // clock date (currentDate)
    nodes, // tree nodes
    made: made.map((m) => ({ ...m, evaluation: m.evaluation ? JSON.parse(m.evaluation) : null, ...outcomeFor(m, nodes, gens) })), // decisions with parsed feedback + outcome (outcomeFor)
    stats: currentStats(startingStats(country), nodes, made), // current stats (currentStats)
    historyEnd: historyEnd(id, country, nodes, made), // off-history state (historyEnd)
    finished: isFinished(nodes, made), // game over? (isFinished)
    report: reportState(id, country), // report (reportState)
    pastPaths: listPastPaths.all(id, country).map((row) => JSON.parse(row.steps)), // abandoned paths (tree.js, strategySummary)
    generating: Boolean(current && current.status === 'pending'), // next decision generating?
    error: Boolean(current && current.status === 'error'), // generation failed?
    generations: Object.fromEntries(gens.filter((g) => g.status === 'done').map((g) => [g.id, { // sources/uncertainty per generation…
      model: g.model, // model
      sources: JSON.parse(g.sources || '[]'), // sources
      uncertainty: g.uncertainty || '', // uncertainty
    }])), // end map
  }; // end state
} // end gameState

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/; // date format check
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i; // user id format check
const countryIds = new Set(COUNTRIES.map((c) => c.id)); // valid nation ids
// JUSTIFICATION DISABLED: const MAX_JUSTIFICATION = 2000; // justification length cap

function sendJson(res, status, body) { // Send a JSON response
  res.writeHead(status, { 'Content-Type': 'application/json' }); // status + header
  res.end(JSON.stringify(body)); // body
} // end sendJson

function readJson(req) { // Read a JSON request body (max 20 kB)
  return new Promise((resolve, reject) => { // promise
    let raw = ''; // body text
    req.on('data', (chunk) => { // each chunk
      raw += chunk; // append
      if (raw.length > 20000) req.destroy(); // too big → drop connection
    }); // end data
    req.on('end', () => { // body complete
      try { // try
        resolve(JSON.parse(raw)); // parse
      } catch (err) { // bad JSON
        reject(err); // reject
      } // end try
    }); // end end
    req.on('error', reject); // stream error
  }); // end promise
} // end readJson

async function handleApi(req, res, reqPath) { // API router → called by the http server for /api/*
  const match = reqPath.match(/^\/api\/users\/([^/]+)(?:\/(country|game|decisions|generate|history|progress))?$/); // /api/users/:id[/sub]
  if (!match || !UUID.test(match[1])) return sendJson(res, 404, { error: 'Not found' }); // bad path or id → 404
  const id = match[1].toLowerCase(); // user id
  const sub = match[2]; // sub-route

  if (req.method === 'GET' && !sub) { // GET /api/users/:id → fetchUser (session.js)
    const user = getUser.get(id); // user row (getUser)
    return user ? sendJson(res, 200, user) : sendJson(res, 404, { error: 'Unknown user' }); // 200 or 404
  } // end route

  if (req.method === 'PUT' && sub === 'country') { // PUT /country → landing.js submit
    let body; // body
    try { // try
      body = await readJson(req); // parse (readJson)
    } catch { // bad JSON
      return sendJson(res, 400, { error: 'Invalid JSON' }); // 400
    } // end try
    const name = typeof body.name === 'string' ? body.name.trim() : ''; // trimmed name
    if (!name || name.length > 60) return sendJson(res, 400, { error: 'Name must be 1–60 characters' }); // 1-60 chars
    if (!countryIds.has(body.country)) return sendJson(res, 400, { error: 'Unknown country' }); // known nation (countryIds)

    saveSelection.run(id, name, body.country); // upsert (saveSelection)
    return sendJson(res, 200, getUser.get(id)); // return user
  } // end route

  // Everything below is about the game for the user's current nation
  const user = getUser.get(id); // user row
  if (!user || !countryIds.has(user.country)) return sendJson(res, 404, { error: 'No nation chosen' }); // must have a nation
  const country = user.country; // nation id

  if (req.method === 'GET' && sub === 'game') { // GET /game → fetchGame (session.js)
    ensureGeneration(id, country); // make sure next decision exists (ensureGeneration)
    ensureAhead(id, country); // pre-generate ahead (ensureAhead)
    return sendJson(res, 200, gameState(id, country)); // full state (gameState)
  } // end route

  if (req.method === 'POST' && sub === 'generate') { // POST /generate → retryGeneration (session.js)
    const spot = frontier(loadNodes(id, country), listDecisions.all(id, country)); // where to grow (frontier)
    if (spot) deleteFailedGeneration.run(id, country, spot.fromKey); // delete the failed generation row
    ensureGeneration(id, country); // start again (ensureGeneration)
    return sendJson(res, 200, gameState(id, country)); // state
  } // end route

  if (req.method === 'POST' && sub === 'history') { // POST /history → retryHistory (session.js)
    let body = {}; // body
    try { // try
      body = await readJson(req); // parse
    } catch { // no body
      // No body: a retry
    } // end try
    if (body.rejoin) { // rejoin requested
      if (!rejoinHistory(id, country)) return sendJson(res, 409, { error: 'There is no historical path to rejoin' }); // rejoinHistory or 409
      ensureGeneration(id, country); // next layers (ensureGeneration)
      ensureAhead(id, country); // ahead (ensureAhead)
      return sendJson(res, 200, gameState(id, country)); // state
    } // end if
    const nodes = loadNodes(id, country); // tree
    const last = atOffHistoryEnd(id, country, nodes, listDecisions.all(id, country)); // off-history end (atOffHistoryEnd)
    if (last) historyFailed.delete(`${country}|${last.node.date}`); // clear failure so historyEnd retries
    return sendJson(res, 200, gameState(id, country)); // state
  } // end route

  if (req.method === 'POST' && sub === 'decisions') { // POST /decisions → makeDecision (session.js)
    let body; // body
    try { // try
      body = await readJson(req); // parse
    } catch { // bad JSON
      return sendJson(res, 400, { error: 'Invalid JSON' }); // 400
    } // end try
    const nodes = loadNodes(id, country); // tree
    const { next } = walkTree(nodes, listDecisions.all(id, country)); // next decision (walkTree)
    if (!next || next.id !== body.decisionId) return sendJson(res, 409, { error: 'That is not your current decision' }); // must be the current decision
    if (!next.options.some((o) => o.id === body.choiceId)) return sendJson(res, 400, { error: 'Unknown choice' }); // must be one of its options
    if (currentDate(id, country) < next.date) return sendJson(res, 409, { error: 'That decision has not come up yet' }); // its date must have arrived (currentDate)
    /* JUSTIFICATION DISABLED: read and length-check the justification
    const justification = typeof body.justification === 'string' ? body.justification.trim() : ''; // trimmed justification
    if (justification.length > MAX_JUSTIFICATION) { // too long
      return sendJson(res, 400, { error: `Keep the justification under ${MAX_JUSTIFICATION} characters` }); // 400
    } // end if
    */
    const justification = ''; // the column stays (REJOINED marks rejoined records); players no longer write one

    const result = saveDecision.run(id, country, next.id, body.choiceId, justification); // insert (saveDecision)
    if (result.changes === 0) return sendJson(res, 409, { error: 'Decision already made' }); // already made → 409
    // JUSTIFICATION DISABLED: evaluateDecision(id, country, next.id); // AI feedback in background, if a justification was written (evaluateDecision)
    ensureGeneration(id, country); // next layers (ensureGeneration)
    ensureAhead(id, country); // ahead (ensureAhead)
    return sendJson(res, 201, gameState(id, country)); // 201 + state (gameState)
  } // end route

  if (req.method === 'POST' && sub === 'report') { // POST /report → retryReport (session.js)
    const row = getReport.get(id, country); // report row
    if (!row || row.status !== 'error') return sendJson(res, 409, { error: 'Nothing to retry' }); // only retry errors
    deleteReport.run(id, country); // delete it
    requestReport(id, country); // write again (requestReport)
    return sendJson(res, 200, gameState(id, country)); // state
  } // end route

  /* JUSTIFICATION DISABLED: POST /evaluate route
  if (req.method === 'POST' && sub === 'evaluate') { // POST /evaluate → retryEvaluation (session.js)
    let body; // body
    try { // try
      body = await readJson(req); // parse
    } catch { // bad JSON
      return sendJson(res, 400, { error: 'Invalid JSON' }); // 400
    } // end try
    const record = listDecisions.all(id, country).find((m) => m.decisionId === body.decisionId); // that decision
    if (!record) return sendJson(res, 404, { error: 'No such decision' }); // unknown → 404
    if (record.evaluationStatus !== 'error') return sendJson(res, 409, { error: 'Nothing to retry' }); // only retry errors
    evaluateDecision(id, country, record.decisionId); // grade again (evaluateDecision)
    return sendJson(res, 200, gameState(id, country)); // state
  } // end route
  */

  if (req.method === 'PUT' && sub === 'progress') { // PUT /progress → saveProgress (session.js)
    let body; // body
    try { // try
      body = await readJson(req); // parse
    } catch { // bad JSON
      return sendJson(res, 400, { error: 'Invalid JSON' }); // 400
    } // end try
    if (typeof body.gameDate !== 'string' || !ISO_DATE.test(body.gameDate)) { // must be YYYY-MM-DD
      return sendJson(res, 400, { error: 'gameDate must be YYYY-MM-DD' }); // 400
    } // end if
    // Forward only, no further than the next decision, and not at all
    // while that decision is still being generated
    const stored = currentDate(id, country); // saved date (currentDate)
    const { next } = walkTree(loadNodes(id, country), listDecisions.all(id, country)); // next decision (walkTree)
    let date = body.gameDate; // requested date
    if (!next) date = stored; // nothing generated → don't move
    else if (date > next.date) date = next.date; // cap at next decision's date
    if (date > stored) saveProgress.run(id, country, date); // only forward (saveProgress statement)
    return sendJson(res, 200, { gameDate: date > stored ? date : stored }); // accepted date
  } // end route

  sendJson(res, 405, { error: 'Method not allowed' }); // unknown route
} // end handleApi

function serveStatic(res, reqPath) { // Serve site files (not data/, ai/, dotfiles, server.js)
  if (reqPath === '/') reqPath = '/index.html'; // / → index.html
  const filePath = path.join(root, reqPath); // absolute file path
  // Keep requests inside the site, and never serve settings, the database,
  // the AI prompts or server code (or any dotfile, such as .env)
  const hidden = ['data', 'ai', 'lib', 'tools', 'node_modules'].map((dir) => path.join(root, dir)); // blocked folders
  const relative = path.relative(root, filePath); // path relative to root
  if ( // reject if…
    !filePath.startsWith(root + path.sep) || // …outside the site
    filePath === __filename || // …server.js
    ['package.json', 'package-lock.json', 'render.yaml'].includes(relative) || // …project files
    hidden.some((p) => filePath === p || filePath.startsWith(p + path.sep)) || // …inside data/ or ai/
    relative.split(path.sep).some((part) => part.startsWith('.')) // …any dotfile (.env)
  ) { // then
    res.writeHead(404); // 404
    res.end('Not found'); // body
    return; // stop
  } // end if
  fs.readFile(filePath, (err, data) => { // read file
    if (err) { // missing
      res.writeHead(404); // 404
      res.end('Not found'); // body
      return; // stop
    } // end if
    const ext = path.extname(filePath); // extension
    // no-cache: browsers check for a newer copy every time, so an update to
    // the game's scripts never mixes with an old cached version
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); // type (types table) + no-cache
    res.end(data); // send
  }); // end readFile
} // end serveStatic

http.createServer((req, res) => { // HTTP server
  let reqPath; // path
  try { // try
    reqPath = decodeURIComponent(req.url.split('?')[0]); // decode path without query
  } catch { // bad encoding
    res.writeHead(400); // 400
    res.end('Bad request'); // body
    return; // stop
  } // end try
  if (reqPath.startsWith('/api/')) { // API request
    handleApi(req, res, reqPath).catch((err) => { // route (handleApi)
      console.error(err); // log
      sendJson(res, 500, { error: 'Server error' }); // 500
    }); // end catch
  } else { // anything else
    serveStatic(res, reqPath); // static file (serveStatic)
  } // end if
}).listen(port, () => { // listen on port
  const mode = !process.env.GEMINI_API_KEY || process.env.AI_MOCK === '1' ? 'mock AI (no API calls)' : 'Gemini API'; // mock or Gemini
  console.log(`Serving ${root} on port ${port} · decisions from ${mode}`); // startup log
}); // end listen

// On shutdown (Render sends SIGTERM before a deploy or restart), wait for
// any writes still on their way to Postgres (lib/store.js)
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    const timeout = setTimeout(() => process.exit(0), 10000); // give up after 10 s
    db.flush().then(() => { clearTimeout(timeout); process.exit(0); });
  });
}
