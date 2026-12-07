/*
  load.js

  Copies the hand-written summaries into the shared history cache, replacing
  nothing that is already there. Run again if ai/prompts/history.md changes,
  since the cache is versioned on it: node ai/history/load.js
*/

const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { ensureHistoryCacheTable, saveCachedHistory } = require('../cache.js');
const { SUMMARIES } = require('./austria-hungary.js');

const db = new DatabaseSync(path.join(__dirname, '..', '..', 'data', 'yourstory.db'));
ensureHistoryCacheTable(db);
for (const [date, summary] of Object.entries(SUMMARIES)) {
  saveCachedHistory(db, 'austria-hungary', date, summary, 'Claude');
}
console.log(`Loaded ${Object.keys(SUMMARIES).length} summaries for Austria-Hungary`);
