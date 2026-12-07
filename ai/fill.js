/*
  fill.js

  Makes sure one spot in the game (a nation plus the options chosen so far)
  is in the shared caches (ai/cache.js): its next layers of decisions, then
  the outcome reports for every option in them. Used by ai/pregenerate.js
  and by the server when a player nears the end of the saved layers.
*/

const { generateTree, generateOutcomes } = require('./generate.js'); // AI calls (ai/generate.js)
const { normalise } = require('./schema.js'); // reply validator (ai/schema.js)
const { getCached, saveCached, promptVersion, getCachedOutcomes, saveCachedOutcomes } = require('./cache.js'); // shared cache helpers (ai/cache.js)

// Stands in for the choices of a branch nobody has played yet
const NO_JUSTIFICATION = '(Pre-generated branch: no player justification.)'; // placeholder justification for unplayed choices → server.js ensureAhead, ai/pregenerate.js

const label = (key) => key || 'opening'; // log label for a path key
const logBase = (country, key) => `pregen-${country.id}-${key.replace(/\//g, '_') || 'start'}`; // log file name base (data/ai-log/)

// `state` is what generateTree() takes: { country, gameDate, stats, path }.
// Rejects if the tree cannot be made; if only the outcome reports fail it
// still resolves, and they are written when the tree is first played.
// `onTree` is called as soon as the tree is in the cache. Resolves to the
// tree's reply.
async function fillSpot(db, country, key, state, { onTree, log = console.log } = {}) { // Put one spot's tree + outcomes in the cache → server.js runAheadQueue, ai/pregenerate.js
  let reply; // tree reply
  const cached = getCached(db, country.id, key); // already cached? (getCached, cache.js)
  if (cached) { // yes
    log(`  ${label(key)}: tree already cached`); // log
    reply = cached.reply; // use it
  } else { // no
    const started = Date.now(); // timer
    const tree = await generateTree(state, { prefix: '', rootParentKey: null, logName: logBase(country, key), patient: true }); // ask AI (generateTree, generate.js), patient retries
    if (tree.mock) throw new Error('No GEMINI_API_KEY in .env (mock trees are not cached)'); // no key → refuse to cache mocks
    saveCached(db, country.id, key, tree.reply, tree.model); // store (saveCached, cache.js)
    log(`  ${label(key)}: ${tree.nodes.length} decisions in ${Math.round((Date.now() - started) / 1000)}s (${tree.model})`); // log
    reply = tree.reply; // use it
  } // end if
  if (onTree) onTree(); // tell server the tree is ready (aheadRunning.treeReady, server.js)

  const version = promptVersion(); // prompt version (promptVersion, cache.js)
  if (getCachedOutcomes(db, country.id, key, version)) { // outcomes cached? (getCachedOutcomes)
    log(`  ${label(key)}: outcomes already cached`); // log
  } else { // no
    const started = Date.now(); // timer
    const { nodes } = normalise(reply, { prefix: '', rootParentKey: null, minDate: state.gameDate }); // reply → nodes (normalise, schema.js)
    try { // try
      const result = await generateOutcomes({ country, path: state.path, stats: state.stats, nodes }, { logName: `${logBase(country, key)}-outcomes`, patient: true }); // ask AI (generateOutcomes, generate.js)
      if (result.mock) throw new Error('No GEMINI_API_KEY in .env (mock reports are not cached)'); // no mocks in cache
      saveCachedOutcomes(db, country.id, key, version, result.outcomes, result.model); // store (saveCachedOutcomes)
      log(`  ${label(key)}: ${Object.keys(result.outcomes).length} outcome reports in ${Math.round((Date.now() - started) / 1000)}s (${result.model})`); // log
    } catch (err) { // failed
      log(`  ${label(key)}: outcomes failed (${err.message})`); // log only; written later when played (ensureOutcomes, server.js)
    } // end try
  } // end if
  return reply; // return tree reply
} // end fillSpot

module.exports = { fillSpot, NO_JUSTIFICATION }; // exports for server.js, ai/pregenerate.js
