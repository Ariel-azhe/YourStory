/*
  generate.js

  Asks the AI for the next few layers of a student's decision tree, and
  for the outcome reports of every option in such a tree (shown after a
  choice), in a second call.

  The system prompt is ai/prompts/system.md, sent unchanged on every call.
  The user message is ai/prompts/state.md with its {{placeholders}} filled
  in from the student's game: their nation, the game date, their current
  attributes, every decision so far (with the justification they wrote)
  and the task (start the game, or continue from their latest choice).
  Outcome reports use the same system prompt (its section 10) with
  ai/prompts/outcome.md, filled in with the tree, as the user message. Edit these files to tune the
  output; the server reads them on every call.

  The call goes to the Gemini API with the key in .env (GEMINI_API_KEY),
  streamed so that a slow but working reply is not cut off, trying each
  model in GEMINI_MODELS (comma-separated) in turn when one is overloaded. With
  no key, or with AI_MOCK=1, a small placeholder tree is made locally
  instead, so the game runs offline and for free.

  Each prompt and reply is saved to data/ai-log/ for checking and tuning.
*/

const fs = require('fs'); // file reads/logs
const path = require('path'); // paths
const { STAT_LABELS } = require('../js/stats.js'); // attribute labels (stats.js)
const { formatGameDate } = require('../js/decisions.js'); // date formatter (decisions.js)
const { // schemas + validators (ai/schema.js)
  RESPONSE_SCHEMA, OUTCOME_SCHEMA, HISTORY_SCHEMA, /* JUSTIFICATION DISABLED: EVALUATION_SCHEMA, */ REPORT_SCHEMA, // JSON schemas sent to Gemini
  normalise, normaliseOutcomes, normaliseHistory, /* JUSTIFICATION DISABLED: normaliseEvaluation, */ normaliseReport, // reply checkers
} = require('./schema.js'); // end import

const PROMPTS = path.join(__dirname, 'prompts'); // ai/prompts folder
const LOG_DIR = path.join(__dirname, '..', 'data', 'ai-log'); // data/ai-log folder
const API = 'https://generativelanguage.googleapis.com/v1beta/models'; // Gemini REST base URL
const DEFAULT_MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-flash-latest']; // tree/outcome/report models, in fallback order (GEMINI_MODELS overrides)
// Justification feedback is shown while the student waits, so it uses the
// fast "lite" models with little thinking (override with GEMINI_EVAL_MODELS).
// On the free tier each model has its own daily limit, so these calls do not
// use up the tree models' requests.
const EVAL_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest']; // feedback models (fast)
const CALL_TIMEOUT_MS = 10 * 60 * 1000; // give up on a call after this long in total
const IDLE_TIMEOUT_MS = 75 * 1000; // or after this long without any streamed text
// Pauses between rounds through the model list. Overload is usually
// short-lived, so a player waiting on a live call gets one quick retry, while
// work done in advance can sit out a long busy spell.
const QUICK_WAITS_MS = [15 * 1000]; // retry pause: live calls
const FAST_WAITS_MS = [3 * 1000]; // feedback the student is waiting for
const PATIENT_WAITS_MS = [30, 60, 120, 240, 300, 300, 300].map((seconds) => seconds * 1000); // retry pauses: pre-generation (patient)

const readPrompt = (name) => fs.readFileSync(path.join(PROMPTS, name), 'utf8'); // read a prompt file
const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? ''); // replace {{key}} placeholders
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0'); // +3 / −2 / ±0

function formatChanges(changes) { // "Stability +3, …" text for prompts
  return Object.keys(STAT_LABELS).map((k) => `${STAT_LABELS[k]} ${signed(changes[k] || 0)}`).join(', '); // one per attribute (STAT_LABELS)
} // end formatChanges

// The user message for this call: the filled-in state.md
function buildStatePrompt({ country, gameDate, stats, path: made }) { // Fill state.md for a tree call → generateTree
  const statsText = Object.keys(STAT_LABELS).map((k) => `- ${STAT_LABELS[k]}: ${stats[k]}/100`).join('\n'); // current stats lines

  const history = made.length === 0 // decisions so far…
    ? 'None yet. History has not diverged.' // none yet
    : made.map(({ node, option, record }, i) => [ // one block per chosen step (walkTree path)
      `${i + 1}. ${formatGameDate(node.date)} — ${node.title}`, // date + title
      `   Situation: ${node.context}`, // situation
      `   Chosen option: ${option.title}. ${option.policy}`, // chosen option
      `   Consequences: ${option.consequences}`, // consequences
      `   Attribute changes: ${formatChanges(option.changes)}`, // stat changes (formatChanges)
      // JUSTIFICATION DISABLED: `   Player's justification: ${record.justification ? `"${record.justification.replace(/\s+/g, ' ')}"` : '(none given; justifications are optional)'}`, // student's justification, if any
    ].join('\n')).join('\n\n'); // join

  let task; // what to ask for
  if (made.length === 0) { // first tree
    task = `No decisions have been made yet. Starting from the historical situation on ${formatGameDate(gameDate)}, ` + // start-of-game task
      `identify the first genuinely pivotal decision facing ${country.ruler} of ${country.name} during the July Crisis of 1914, ` + // text
      'and generate approximately 3 layers of the branching decision tree from it. ' + // text
      `Its date must be on or after ${gameDate}. Because there is no previous decision, use outcomeSummary to summarise ` + // text
      `${country.name}'s position at the start of the crisis, and worldEvolution for developments up to the first decision.`; // text
  } else { // continuing
    const last = made[made.length - 1]; // last choice
    task = `The player has just chosen "${last.option.title}" in "${last.node.title}" (${formatGameDate(last.node.date)}). ` + // continue-from task
      'Starting from that decision, apply its consequences, simulate the world forward, and generate approximately ' + // text
      `3 subsequent layers of the branching decision tree. The first new decision must be dated on or after ${gameDate}. ` + // text
      'Do not reopen decisions already made.'; // text
  } // end if

  return fill(readPrompt('state.md'), { // fill state.md (fill/readPrompt)
    nation: country.name, // {{nation}}
    ruler: country.ruler, // {{ruler}}
    nationSummary: country.summary, // {{nationSummary}}
    gameDate: `${formatGameDate(gameDate)} (${gameDate})`, // {{gameDate}}
    stats: statsText, // {{stats}}
    history, // {{history}}
    task, // {{task}}
  }); // end values
} // end buildStatePrompt

const modelList = (env, fallback) => { // Model list from env var, else default
  const models = (process.env[env] || '').split(',').map((m) => m.trim()).filter(Boolean); // split comma list
  return models.length ? models : fallback; // env list or fallback
}; // end modelList

// `fast` calls use the lite models with low thinking and fewer tokens
async function callGemini(system, user, key, attempts, schema = RESPONSE_SCHEMA, { patient = false, fast = false } = {}) { // THE Gemini call: stream JSON, fall back across models, retry rounds → used only by runAi
  const list = fast ? modelList('GEMINI_EVAL_MODELS', EVAL_MODELS) : modelList('GEMINI_MODELS', DEFAULT_MODELS); // lite models for fast (EVAL_MODELS), else DEFAULT_MODELS
  const body = JSON.stringify({ // request body
    systemInstruction: { parts: [{ text: system }] }, // system prompt (system.md)
    contents: [{ role: 'user', parts: [{ text: user }] }], // user message (filled template)
    generationConfig: { // settings
      responseMimeType: 'application/json', // force JSON
      responseSchema: schema, // shape it must follow (ai/schema.js)
      temperature: fast ? 0.3 : 0.8, // creativity
      maxOutputTokens: fast ? 4000 : 60000, // token cap
      ...(fast ? { thinkingConfig: { thinkingLevel: 'low' } } : {}), // fast → low thinking
    }, // end config
  }); // end body

  let lastError; // last failure
  const waits = patient ? PATIENT_WAITS_MS : fast ? FAST_WAITS_MS : QUICK_WAITS_MS; // pause list (patient/fast/quick)
  const outOfQuota = new Set(); // models that have used up today's requests
  for (let round = 0; round <= waits.length; round++) { // retry rounds
    if (round > 0) { // not the first round
      if (patient) console.log(`  Gemini busy; retry ${round} of ${waits.length} in ${waits[round - 1] / 1000}s`); // log
      await new Promise((r) => setTimeout(r, waits[round - 1])); // wait
    } // end if
    for (const model of list) { // try each model
      if (outOfQuota.has(model)) continue; // skip quota-exhausted
      const started = Date.now(); // timer
      const note = (outcome) => attempts.push({ model, seconds: Math.round((Date.now() - started) / 1000), outcome }); // log attempt into runAi's log
      const controller = new AbortController(); // lets us cancel the fetch
      const total = setTimeout(() => controller.abort(new Error('no reply in time')), CALL_TIMEOUT_MS); // overall timeout
      let idle = setTimeout(() => controller.abort(new Error('stopped replying')), IDLE_TIMEOUT_MS); // idle (no text) timeout
      let textOut = ''; // reply text
      let finishReason = ''; // why it stopped
      let modelVersion = model; // exact model version
      let usage; // token usage
      try { // try
        const res = await fetch(`${API}/${model}:streamGenerateContent?alt=sse`, { // streaming endpoint (server-sent events)
          method: 'POST', // POST
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, // JSON + API key header (key only from .env)
          body, // request
          signal: controller.signal, // abort hook
        }); // end fetch
        if (!res.ok) { // HTTP error
          const data = await res.json().catch(() => ({})); // error body
          lastError = new Error(`${model}: ${(data.error && data.error.message) || res.statusText}`); // message
          note(`HTTP ${res.status}`); // log
          if (res.status === 429 && /per day/i.test(lastError.message)) outOfQuota.add(model); // daily quota hit → skip model from now
          if ([429, 500, 503, 504, 404].includes(res.status)) continue; // try the next model
          throw lastError; // other errors → give up
        } // end if
        // Server-sent events, one JSON chunk of the reply per "data:" line
        const decoder = new TextDecoder(); // bytes → text
        let buffer = ''; // unfinished line
        for await (const chunk of res.body) { // each chunk
          clearTimeout(idle); // reset idle timer…
          idle = setTimeout(() => controller.abort(new Error('stopped replying')), IDLE_TIMEOUT_MS); // …again
          buffer += decoder.decode(chunk, { stream: true }); // append text
          const lines = buffer.split(/\r?\n/); // split lines
          buffer = lines.pop(); // keep partial line
          for (const line of lines) { // each full line
            if (!line.startsWith('data:')) continue; // only "data:" lines
            const data = JSON.parse(line.slice(5)); // parse event JSON
            const candidate = (data.candidates || [])[0]; // first candidate
            for (const part of (candidate && candidate.content && candidate.content.parts) || []) { // its parts
              if (!part.thought && part.text) textOut += part.text; // keep answer text, skip "thought" parts
            } // end parts
            if (candidate && candidate.finishReason) finishReason = candidate.finishReason; // finish reason
            if (data.modelVersion) modelVersion = data.modelVersion; // model version
            if (data.usageMetadata) usage = data.usageMetadata; // usage
          } // end lines
        } // end chunks
      } catch (err) { // network/abort error
        if (err === lastError) throw err; // rethrow fatal HTTP error
        const reason = controller.signal.aborted ? controller.signal.reason.message : err.message; // timeout reason or error
        lastError = new Error(`${model}: ${reason}`); // record
        note(lastError.message); // log
        continue; // next model
      } finally { // always
        clearTimeout(total); // clear timer
        clearTimeout(idle); // clear timer
      } // end try
      if (!textOut) { // no text
        lastError = new Error(`${model}: empty reply (${finishReason || 'blocked'})`); // error
        note(lastError.message); // log
        continue; // next model
      } // end if
      if (finishReason === 'MAX_TOKENS') { // truncated
        lastError = new Error(`${model}: reply was cut off (too long)`); // error
        note(lastError.message); // log
        continue; // next model
      } // end if
      let reply; // parsed JSON
      try { // try
        reply = JSON.parse(textOut); // parse
      } catch (err) { // broken JSON
        lastError = new Error(`${model}: reply was not complete JSON (${finishReason || 'stream ended early'})`); // error
        note(lastError.message); // log
        continue; // next model
      } // end try
      note('ok'); // success
      return { model: modelVersion, text: textOut, reply, usage }; // return to runAi
    } // end models
    if (outOfQuota.size === list.length) break; // waiting will not help today
  } // end rounds
  throw lastError || new Error('No model available'); // all failed
} // end callGemini

// A small fixed tree in the same shape as a real reply, for running
// without an API key
function mockReply({ country, gameDate, path: made }) { // Offline placeholder tree (same shape as AI reply)
  const step = made.length; // depth
  const option = (id, title, icon, d) => ({ // option builder
    id, title, icon, // ids
    historical: false, // historical flag
    policy: `[Mock] ${title}: the ${country.ruler.split(' ')[0].toLowerCase()} commits ${country.name} to this course.`, // policy
    objective: '[Mock] Placeholder objective.', // objective
    consequences: '[Mock] Placeholder consequences.', // consequences
    reasoning: '[Mock] Placeholder historical reasoning.', // reasoning
    changes: { stability: d.stability, economicStrength: d.economy, warSupport: d.warSupport }, // changes
    changeNotes: '[Mock] Placeholder explanation of the changes.', // notes
  }); // end option
  const fields = [{ field: 'political-science', theories: [{ name: 'Security dilemma', description: '[Mock] Placeholder.' }] }]; // fields
  const node = (id, parentOption, days, title) => ({ // node builder
    id, parentOption, date: new Date(Date.parse(`${gameDate}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10), // date = gameDate + days
    title, icon: 'scroll', leadIn: parentOption ? '[Mock] Time passes on this branch.' : '', context: '[Mock] A pivotal moment arrives.', fields,
    options: [ // options
      option('a', 'Hold Firm', 'shield', { stability: 2, economy: -1, warSupport: 3 }), // option a
      option('b', 'Seek Compromise', 'handshake', { stability: -2, economy: 2, warSupport: -4 }), // option b
    ], // end options
  }); // end node
  return { // reply
    outcomeSummary: step ? '[Mock] Your last decision takes effect.' : `[Mock] ${country.name} at the start of the July Crisis.`, // summary
    worldEvolution: '[Mock] The great powers watch each other closely.', // world
    nodes: [ // nodes
      node('N1', '', 5, `Mock Decision ${step + 1}`), // root
      node('N2a', 'N1:a', 30, `Mock Decision ${step + 2}A`), // branch a
      node('N2b', 'N1:b', 20, `Mock Decision ${step + 2}B`), // branch b
    ], // end nodes
    sources: [], // no sources
    uncertainty: '[Mock] Placeholder content generated offline.', // uncertainty
  }; // end reply
} // end mockReply

// One AI call (or a mock reply), logged to data/ai-log/<logName>.json.
// Resolves to { reply, model, mock, result } where result is what
// `finish` makes of the reply.
async function runAi({ user, schema, mockFn, finish, logName, patient, fast }) { // One AI call (or mock) + validation + log → used by every generate* function
  const system = readPrompt('system.md'); // system prompt (system.md)
  const key = process.env.GEMINI_API_KEY; // API key (.env only)
  const mock = !key || process.env.AI_MOCK === '1'; // no key or AI_MOCK=1 → mock

  const log = { at: new Date().toISOString(), mock, attempts: [], user }; // log record
  try { // try
    let reply; // reply
    if (mock) { // mock mode
      reply = mockFn(); // placeholder
      log.model = 'mock'; // log model
    } else { // live
      const call = await callGemini(system, user, key, log.attempts, schema, { patient, fast }); // call Gemini (callGemini)
      Object.assign(log, { model: call.model, usage: call.usage, raw: call.text }); // log model/usage/raw
      reply = call.reply; // parsed reply
    } // end if
    return { reply, model: log.model, mock, result: finish(reply) }; // validate (finish = a normalise* from schema.js)
  } catch (err) { // failed
    log.error = err.message; // log error
    throw err; // rethrow to caller
  } finally { // always
    try { // try
      fs.mkdirSync(LOG_DIR, { recursive: true }); // ensure log dir
      fs.writeFileSync(path.join(LOG_DIR, `${logName}.json`), JSON.stringify(log, null, 2)); // write data/ai-log/<logName>.json
    } catch { // ignore log errors
      // Logging is only for debugging
    } // end try
  } // end finally
} // end runAi

// Generate the next layers. `state` is { country, gameDate, stats, path }
// (path from walkTree in js/decisions.js); `prefix` and `rootParentKey` are
// passed to normalise(). Resolves to { nodes, sources, uncertainty, model,
// reply (the parsed AI reply, for the cache in server.js), mock }.
async function generateTree(state, { prefix, rootParentKey, logName, patient }) { // Next tree layers → server.js ensureGeneration, fill.js
  const { reply, model, mock, result } = await runAi({ // one AI call (runAi)
    user: buildStatePrompt(state), // prompt (buildStatePrompt)
    schema: RESPONSE_SCHEMA, // schema (RESPONSE_SCHEMA)
    mockFn: () => mockReply(state), // offline (mockReply)
    finish: (r) => normalise(r, { prefix, rootParentKey, minDate: state.gameDate }), // validate + prefix ids (normalise, schema.js)
    logName, // log file
    patient, // retry style
  }); // end options
  return { ...result, model, reply, mock }; // nodes etc + raw reply for the cache
} // end generateTree

// The key of an option in outcome reports: ids as the AI wrote them
const outcomeKey = (node, option) => `${node.sourceId || node.id.replace(/^g\d+-/, '')}:${option.id}`; // Outcome key "N1:a" using the AI's own ids (strip g<id>- prefix) → server.js outcomeFor

// The user message for the outcome reports of one tree: the filled-in
// outcome.md. `state` is { country, path (choices before this tree), stats
// (attributes at its start), nodes (the tree, as normalise() returns it) }.
function buildOutcomePrompt({ country, path: earlier, stats, nodes }) { // Fill outcome.md for one tree → generateOutcomes
  const history = earlier.length === 0 // choices before this tree
    ? 'None. This tree starts the game.' // none
    : earlier.map(({ node: n, option: o }, i) => `${i + 1}. ${formatGameDate(n.date)} — ${n.title}: chose ${o.title}.`).join('\n'); // one line each
  const statsText = Object.keys(STAT_LABELS).map((k) => `- ${STAT_LABELS[k]}: ${stats[k]}/100`).join('\n'); // stats lines

  // Attributes on arriving at each node, following its branch
  const before = new Map([[nodes[0].id, stats]]); // stats on arriving at each node
  const child = (node, option) => nodes.find((n) => n.parentKey === `${node.id}:${option.id}`); // child of an option
  const tree = nodes.map((node) => { // one text block per node
    const at = before.get(node.id) || stats; // stats here
    const lines = [`Decision ${node.sourceId || node.id} — ${formatGameDate(node.date)} — ${node.title}`, `Situation: ${node.context}`]; // header + situation
    for (const o of node.options) { // each option
      const after = Object.fromEntries(Object.keys(STAT_LABELS).map((k) => [k, Math.max(0, Math.min(100, at[k] + (o.changes[k] || 0)))])); // stats after it (clamped)
      const next = child(node, o); // next decision on its branch
      if (next) before.set(next.id, after); // pass stats down
      lines.push( // lines…
        `- Option key ${outcomeKey(node, o)}: ${o.title}`, // option key (outcomeKey)
        `  Policy: ${o.policy}`, // policy
        `  Objective: ${o.objective}`, // objective
        `  Expected consequences: ${o.consequences}`, // consequences
        `  Attribute changes: ${Object.keys(STAT_LABELS).map((k) => `${STAT_LABELS[k]} ${signed(o.changes[k] || 0)} (${at[k]} → ${after[k]})`).join(', ')}`, // changes before → after
        `  Notes: ${o.changeNotes}`, // notes
        next // next decision…
          ? `  Next decision on this branch: ${formatGameDate(next.date)}, "${next.title}". Lead-in: ${next.leadIn} Context: ${next.context}` // …its intro
          : '  Next decision on this branch: none generated yet.', // …or none
      ); // end push
    } // end options
    return lines.join('\n'); // node text
  }).join('\n\n'); // join nodes

  return fill(readPrompt('outcome.md'), { nation: country.name, ruler: country.ruler, history, stats: statsText, tree }); // fill outcome.md
} // end buildOutcomePrompt

function mockOutcomes({ nodes }) { // Offline placeholder outcomes
  return { // return
    outcomes: nodes.flatMap((node) => node.options.map((o) => ({ // one per option
      option: outcomeKey(node, o), // key
      headline: `[Mock] ${o.title} Takes Effect`, // headline
      immediate: `[Mock] Your government carries out ${o.title}. ${o.consequences}`, // immediate
      reactions: [ // reactions
        { actor: '[Mock] Your ministers', reaction: 'Placeholder reaction.' }, // reaction
        { actor: '[Mock] A neighbouring power', reaction: 'Placeholder reaction.' }, // reaction
      ], // end reactions
      attributeExplanation: `[Mock] ${o.changeNotes}`, // explanation
      historicalComparison: '[Mock] Placeholder: what really happened at this point.', // history
      lookingAhead: '[Mock] Placeholder: the road to your next decision.', // ahead
      uncertainty: '[Mock] Placeholder content generated offline.', // uncertainty
      strategy: { rating: o.id === 'a' ? 4 : 2, reason: '[Mock] Placeholder strategic judgement.' }, // fixed ratings
    }))), // end map
  }; // end object
} // end mockOutcomes

// Outcome reports for every option of a tree (see buildOutcomePrompt).
// Resolves to { outcomes: { "<node id>:<option id>": report }, model, mock }.
async function generateOutcomes(state, { logName, patient }) { // Outcome reports for a tree → server.js ensureOutcomes, fill.js
  const keys = state.nodes.flatMap((node) => node.options.map((o) => outcomeKey(node, o))); // expected option keys
  const { model, mock, result } = await runAi({ // one AI call (runAi)
    user: buildOutcomePrompt(state), // prompt (buildOutcomePrompt)
    schema: OUTCOME_SCHEMA, // schema (OUTCOME_SCHEMA)
    mockFn: () => mockOutcomes(state), // offline (mockOutcomes)
    finish: (reply) => normaliseOutcomes(reply, keys), // validate (normaliseOutcomes, schema.js)
    logName, // log file
    patient, // retry style
  }); // end options
  return { outcomes: result, model, mock }; // result
} // end generateOutcomes

// What really happened up to each of `dates` (YYYY-MM-DD), in one call.
// Resolves to { summaries: { [date]: summary }, model, mock }.
async function generateHistory(country, dates, { logName, patient }) { // Real-history summaries for dates → server.js requestHistory, pregenerate.js
  const { model, mock, result } = await runAi({ // one AI call (runAi)
    user: fill(readPrompt('history.md'), { // fill history.md
      nation: country.name, // {{nation}}
      ruler: country.ruler, // {{ruler}}
      dates: dates.map((d) => `- ${d}`).join('\n'), // {{dates}}
    }), // end fill
    schema: HISTORY_SCHEMA, // schema (HISTORY_SCHEMA)
    mockFn: () => ({ // offline placeholder
      entries: dates.map((date) => ({ // one per date
        date, // date
        headline: '[Mock] What Really Happened', // headline
        description: `[Mock] Placeholder: real events up to ${date}.`, // description
        events: [{ date: '1914-06-28', event: '[Mock] Archduke Franz Ferdinand is assassinated in Sarajevo.' }], // events
        situation: `[Mock] Placeholder: the real situation on ${date}.`, // situation
      })), // end map
      sources: [], // sources
      uncertainty: '[Mock] Placeholder.', // uncertainty
    }), // end mock
    finish: (reply) => normaliseHistory(reply, dates), // validate (normaliseHistory)
    logName, // log file
    patient, // retry style
  }); // end options
  return { summaries: result, model, mock }; // result
} // end generateHistory

/* JUSTIFICATION DISABLED: buildEvaluationPrompt + evaluateJustification (evaluate.md)
// The user message asking for feedback on a justification (evaluate.md).
// `stats` are the attributes before the choice.
function buildEvaluationPrompt({ country, stats, node, option, justification }) { // Fill evaluate.md for one justification → evaluateJustification
  const lines = (list) => list.map((x) => `- ${x}`).join('\n'); // bullet list helper
  return fill(readPrompt('evaluate.md'), { // fill evaluate.md
    nation: country.name, // {{nation}}
    ruler: country.ruler, // {{ruler}}
    stats: Object.keys(STAT_LABELS).map((k) => `- ${STAT_LABELS[k]}: ${stats[k]}/100`).join('\n'), // {{stats}} before the choice
    decision: [ // {{decision}}…
      `${formatGameDate(node.date)} — ${node.title}`, // date + title
      `Situation: ${[node.leadIn, node.context].filter(Boolean).join(' ')}`, // situation
      'Options:', // label
      lines(node.options.map((o) => `${o.title}${o.historical === true ? ' (what the real government did)' : ''}: ${o.policy}`)), // all options (marks the historical one)
    ].join('\n'), // join
    fields: lines((node.fields || []).flatMap((f) => (f.theories || []).map((t) => `${f.field}: ${t.name}. ${t.description}`))) || 'None listed.', // {{fields}} theories listed for this decision
    choice: [ // {{choice}}…
      `${option.title}. ${option.policy}`, // option
      `Objective: ${option.objective}`, // objective
      `Immediate consequences: ${option.consequences}`, // consequences
      `Attribute changes: ${formatChanges(option.changes)}`, // changes
    ].join('\n'), // join
    // The justification sits between triple quotes in the prompt
    justification: justification.replace(/"{3,}/g, '"'), // {{justification}}, triple quotes collapsed (prompt-injection guard)
  }); // end fill
} // end buildEvaluationPrompt

// Feedback on the student's justification for one choice, written while
// they wait. Resolves to { evaluation, model, mock }.
async function evaluateJustification(state, { logName }) { // AI feedback → server.js evaluateDecision
  const { model, mock, result } = await runAi({ // one fast AI call (runAi)
    user: buildEvaluationPrompt(state), // prompt (buildEvaluationPrompt)
    schema: EVALUATION_SCHEMA, // schema (EVALUATION_SCHEMA)
    mockFn: () => ({ // offline placeholder
      score: 50, level: 'Developing', summary: '[Mock] Placeholder feedback on your reasoning.', // score/level/summary
      criteria: ['evidence', 'theory', 'consequences', 'perspectives'].map((criterion) => ({ criterion, rating: 2, comment: '[Mock] Placeholder.' })), // 4 criteria (CRITERIA keys)
      strength: '[Mock] Placeholder.', improve: '[Mock] Placeholder.', correction: '', // strength/improve/correction
    }), // end mock
    finish: normaliseEvaluation, // validate (normaliseEvaluation, schema.js)
    logName, // log file
    fast: true, // lite models, low thinking (callGemini)
  }); // end options
  return { evaluation: result, model, mock }; // result
} // end evaluateJustification
*/

// The user message asking for the learning report (report.md). `steps` are
// every decision the student made, oldest first: { node, option, record,
// earlier } where `earlier` marks a path they left when they rejoined
// history; `strategy` is strategySummary() from js/decisions.js.
function buildReportPrompt({ country, startStats, finalStats, steps, strategy }) { // Fill report.md → generateReport
  const decisions = steps.map(({ node, option, record, earlier }, i) => { // one block per decision (steps from server.js requestReport)
    const lines = [ // lines…
      `${i + 1}. ${formatGameDate(node.date)} — ${node.title}${earlier ? ' (on the earlier path the player left when returned to history)' : ''}`, // date + title (+ earlier-path note)
      `   Situation: ${node.context}`, // situation
      `   Chosen option: ${option.title}${option.historical === true ? ' (what the real government did)' : ''}. ${option.policy}`, // chosen option
      record.strategy // strategy rating (server.js strategyOf)…
        ? `   Strategy: rated ${record.strategy.rating}/5 (${record.strategy.points} points); best option: ${record.strategy.bestTitle}. ${record.strategy.reason}` // …chosen vs best
        : '   Strategy: not rated.', // …or none
      /* JUSTIFICATION DISABLED: justification line in the report prompt
      record.justification // justification is optional…
        ? `   Player's justification: """${record.justification.replace(/"{3,}/g, '"').replace(/\s+/g, ' ')}"""` // …quotes collapsed
        : "   Player's justification: none written.", // …none
      */
    ]; // end lines
    return lines.join('\n'); // block text
  }).join('\n\n'); // join
  return fill(readPrompt('report.md'), { // fill report.md
    nation: country.name, // {{nation}}
    ruler: country.ruler, // {{ruler}}
    score: [ // {{score}} from strategySummary (decisions.js)
      `- Overall: ${strategy.score}/100 from ${strategy.count} rated choices; the best option on offer ${strategy.best} times`, // overall
      `- Rank: ${strategy.rank}${strategy.next ? ` (next rank: ${strategy.next.title} at ${strategy.next.min})` : ' (the highest rank)'}`, // rank + next
    ].join('\n'), // join
    stats: Object.keys(STAT_LABELS).map((k) => `- ${STAT_LABELS[k]}: ${startStats[k]} at the start, ${finalStats[k]} at the end`).join('\n'), // {{stats}} start vs end
    decisions, // {{decisions}}
  }); // end fill
} // end buildReportPrompt

// The learning report at the end of the game. Resolves to { report, model, mock }.
async function generateReport(state, { logName }) { // Learning report → server.js requestReport
  const { model, mock, result } = await runAi({ // one AI call (runAi)
    user: buildReportPrompt(state), // prompt (buildReportPrompt)
    schema: REPORT_SCHEMA, // schema (REPORT_SCHEMA)
    mockFn: () => ({ // offline placeholder
      headline: '[Mock] Your Learning Report', // headline
      scoreMeaning: '[Mock] Placeholder explanation of your score.', // score meaning
      strengths: ['[Mock] Placeholder strength.'], // strengths
      nextSteps: ['[Mock] Placeholder next step.'], // next steps
      journey: '[Mock] Placeholder summary of your strategy.', // journey
    }), // end mock
    finish: normaliseReport, // validate (normaliseReport)
    logName, // log file
  }); // end options
  return { report: result, model, mock }; // result
} // end generateReport

module.exports = { // exports → server.js, fill.js, pregenerate.js
  generateTree, generateOutcomes, generateHistory, /* JUSTIFICATION DISABLED: evaluateJustification, */ generateReport, outcomeKey, // names
  buildStatePrompt, buildOutcomePrompt, /* JUSTIFICATION DISABLED: buildEvaluationPrompt, */ buildReportPrompt, callGemini, // names
}; // end exports

