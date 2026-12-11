/*
  pregenerate.js

  Fills the shared tree cache (ai/cache.js) ahead of time, so a demo or a
  class does not wait for the AI, together with the outcome reports for
  every option of each tree (one more call per tree). Every result is still
  written by the AI; it is just generated beforehand and saved in
  data/yourstory.db.

    node ai/pregenerate.js                 opening tree of every nation
    node ai/pregenerate.js serbia russia   only these nations
    node ai/pregenerate.js --continue      also the next layers after every
                                           final option of each opening tree
    node ai/pregenerate.js --history       only what really happened up to the
                                           date of each off-history ending of
                                           the saved trees (one call per nation)

  Trees and outcome reports already in the cache are skipped, so it is
  safe to run again (for example after a failure). Pre-generated
  continuations have no player justification to go on. The server can keep
  running meanwhile, but will not know what this script is working on, so
  avoid playing the same nation. With DATABASE_URL (Postgres), a running
  server only sees what this script saved after it restarts.
*/

const path = require('path'); // paths
const { openDatabase } = require('../lib/store.js'); // same database as server.js (SQLite file or Postgres)

const root = path.join(__dirname, '..'); // project root
try { // load .env
  process.loadEnvFile(path.join(root, '.env')); // GEMINI_API_KEY etc.
} catch { // no .env
  // Without a key, generateTree makes mock trees, which are not cached
} // end try

const { COUNTRIES } = require('../js/countries.js'); // nations (countries.js)
const { STATS } = require('../js/stats.js'); // start stats (stats.js)
const { START_DATE, optionKey, walkTree, currentStats, offHistoryEnd } = require('../js/decisions.js'); // tree helpers (decisions.js)
const { normalise } = require('./schema.js'); // reply validator (schema.js)
const { // cache helpers (cache.js)
  ensureCacheTable, ensureOutcomeCacheTable, ensureHistoryCacheTable, promptVersion, // names
  getCached, getCachedHistory, saveCachedHistory, // names
} = require('./cache.js'); // end import
const { generateHistory } = require('./generate.js'); // history AI call (generate.js)
const { fillSpot, NO_JUSTIFICATION } = require('./fill.js'); // one-spot filler (fill.js)

const args = process.argv.slice(2); // CLI args
const deeper = args.includes('--continue'); // --continue → also the layer after the opening
const wanted = args.filter((a) => !a.startsWith('--')); // nation ids given
const countries = wanted.length ? COUNTRIES.filter((c) => wanted.includes(c.id)) : COUNTRIES; // selected nations (all if none)

const db = openDatabase(path.join(root, 'data', 'yourstory.db')); // open DB (lib/store.js)
ensureCacheTable(db); // ensure tree_cache (cache.js)
ensureOutcomeCacheTable(db); // ensure outcome_cache
ensureHistoryCacheTable(db); // ensure history_cache
db.restore(); // with Postgres: load the saved caches (lib/store.js)

// The date of every off-history ending of the saved trees, then one call
// for the summaries still missing
async function fillHistory(country) { // Pre-write "what really happened" for every off-history ending (--history)
  const opening = getCached(db, country.id, ''); // opening tree (getCached)
  if (!opening) return console.log('  no opening tree saved'); // none → stop
  const dates = new Set(); // ending dates found
  const start = (reply, parentKey, generationId, minDate, base, prior) => { // walk a cached tree and its cached continuations
    const nodes = normalise(reply, { prefix: `g${generationId}-`, rootParentKey: parentKey, minDate }).nodes // reply → nodes (normalise)
      .map((n) => ({ ...n, generationId })); // tag with generation
    const all = [...base, ...nodes]; // nodes so far
    const visit = (n, soFar) => { // depth-first walk
      for (const o of n.options) { // each option
        const planned = [...soFar, { decisionId: n.id, choiceId: o.id, justification: NO_JUSTIFICATION }]; // choices to here
        const child = all.find((x) => x.parentKey === optionKey(n, o.id)); // child decision (optionKey)
        if (child) { visit(child, planned); continue; } // go down
        const cont = getCached(db, country.id, planned.map((m) => m.choiceId).join('/')); // cached continuation?
        if (cont) start(cont.reply, optionKey(n, o.id), generationId + 1, n.date, all, planned); // walk it too
        else if (offHistoryEnd(all, planned)) dates.add(n.date); // off-history end (offHistoryEnd) → need summary
      } // end options
    }; // end visit
    visit(nodes[0], prior); // start at root
  }; // end start
  start(opening.reply, null, 1, START_DATE, [], []); // walk from the opening
  const missing = [...dates].filter((d) => !getCachedHistory(db, country.id, d)).sort(); // dates without a summary (getCachedHistory)
  console.log(`  ${dates.size} ending dates, ${missing.length} missing`); // log
  if (missing.length === 0) return; // nothing to do
  const r = await generateHistory(country, missing, { logName: `pregen-history-${country.id}`, patient: true }); // one AI call for all dates (generateHistory)
  if (r.mock) throw new Error('No GEMINI_API_KEY in .env (mock summaries are not cached)'); // no mocks in cache
  for (const [date, summary] of Object.entries(r.summaries)) saveCachedHistory(db, country.id, date, summary, r.model); // store each (saveCachedHistory)
  console.log(`  ${Object.keys(r.summaries).length} summaries saved (${r.model})`); // log
} // end fillHistory

(async () => { // main
  for (const country of countries) { // each nation
    console.log(country.name); // log
    if (args.includes('--history')) { // --history mode
      await fillHistory(country).catch((err) => console.log(`  failed: ${err.message.split('\n')[0].slice(0, 160)}`)); // fill summaries
      continue; // next nation
    } // end if
    const start = { ...STATS[country.territories[0]] }; // start stats (home territory)
    try { // try
      const reply = await fillSpot(db, country, '', { country, gameDate: START_DATE, stats: start, path: [] }); // opening tree + outcomes (fillSpot)
      if (!deeper) continue; // stop unless --continue

      // Every option that ends a branch of the opening tree
      const { nodes } = normalise(reply, { prefix: '', rootParentKey: null, minDate: START_DATE }); // opening → nodes
      const children = new Set(nodes.map((n) => n.parentKey)); // parentKeys used
      for (const leaf of nodes) { // each decision
        for (const option of leaf.options) { // each option
          if (children.has(`${leaf.id}:${option.id}`)) continue; // has a child → not an end
          // Rebuild the choices that lead to this option
          const made = []; // choices leading here
          for (let n = leaf, o = option; n; ) { // walk up to the root
            made.unshift({ decisionId: n.id, choiceId: o.id, justification: NO_JUSTIFICATION }); // prepend choice
            if (!n.parentKey) break; // reached root
            const [pid, poid] = n.parentKey.split(':'); // parent ids
            n = nodes.find((x) => x.id === pid); // parent node
            o = n.options.find((x) => x.id === poid); // parent option
          } // end walk up
          const chosen = walkTree(nodes, made).path; // path (walkTree)
          await fillSpot(db, country, made.map((m) => m.choiceId).join('/'), { // fill next layer for this branch (fillSpot)
            country, // nation
            gameDate: leaf.date, // its date
            stats: currentStats(start, nodes, made), // stats after those choices (currentStats)
            path: chosen, // path
          }).catch((err) => console.log(`  ${made.map((m) => m.choiceId).join('/')}: failed (${err.message})`)); // log failures and continue
        } // end options
      } // end nodes
    } catch (err) { // failed
      console.log(`  failed: ${err.message}`); // log
    } // end try
  } // end nations
  await db.flush(); // with Postgres: wait until every result is saved there
  process.exit(0); // the Postgres connection would otherwise keep the script running
})(); // end main
