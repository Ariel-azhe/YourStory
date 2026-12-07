/*
  schema.js

  The JSON shape the AI must return (passed to Gemini as responseSchema, so
  the reply always parses), and normalise(), which checks a reply and turns
  it into the nodes server.js stores. See ai/prompts/system.md, section 9,
  for what each field means to the model.
*/

const { OPTION_ICONS } = require('../js/icons.js'); // allowed icon names (icons.js)
const { FIELDS } = require('../js/decisions.js'); // field ids (decisions.js)

const text = { type: 'STRING' }; // schema: string
const icon = { type: 'STRING', enum: OPTION_ICONS }; // schema: icon name from OPTION_ICONS
const change = { type: 'INTEGER' }; // schema: integer

const RESPONSE_SCHEMA = { // Tree reply shape → callGemini responseSchema (generateTree); also hashed in promptVersion (cache.js)
  type: 'OBJECT', // object
  properties: { // fields
    outcomeSummary: text, // story so far (→ first node's outcome)
    worldEvolution: text, // world events (→ first node's leadIn)
    nodes: { // decision nodes
      type: 'ARRAY', // array
      items: { // each node
        type: 'OBJECT', // object
        properties: { // node fields
          id: text, // AI's id e.g. "N1"
          parentOption: text, // "N1:a" or "" for root
          date: { type: 'STRING', description: 'YYYY-MM-DD' }, // date
          title: text, // title
          icon, // icon
          leadIn: text, // intro text
          context: text, // the question
          fields: { // academic fields
            type: 'ARRAY', // array
            items: { // each field
              type: 'OBJECT', // object
              properties: { // props
                field: { type: 'STRING', enum: Object.keys(FIELDS) }, // field id (FIELDS)
                theories: { // theories
                  type: 'ARRAY', // array
                  items: { // each theory
                    type: 'OBJECT', // object
                    properties: { name: text, description: text }, // name + description
                    required: ['name', 'description'], // required
                  }, // end theory
                }, // end theories
              }, // end props
              required: ['field', 'theories'], // required
            }, // end field
          }, // end fields
          options: { // options
            type: 'ARRAY', // array
            items: { // each option
              type: 'OBJECT', // object
              properties: { // option fields
                id: text, // id
                title: text, // title
                icon, // icon
                historical: { type: 'BOOLEAN', description: 'True only if this is what the real government actually did' }, // real-history flag (offHistoryEnd, decisions.js)
                policy: text, // what it does
                objective: text, // aim
                consequences: text, // consequences
                reasoning: text, // reasoning
                changes: { // stat changes
                  type: 'OBJECT', // object
                  properties: { stability: change, economicStrength: change, warSupport: change }, // three integers
                  required: ['stability', 'economicStrength', 'warSupport'], // required
                  propertyOrdering: ['stability', 'economicStrength', 'warSupport'], // order
                }, // end changes
                changeNotes: text, // why changes
              }, // end option fields
              required: ['id', 'title', 'icon', 'historical', 'policy', 'objective', 'consequences', 'changes', 'changeNotes', 'reasoning'], // required
              propertyOrdering: ['id', 'title', 'icon', 'historical', 'policy', 'objective', 'consequences', 'changes', 'changeNotes', 'reasoning'], // order
            }, // end option
          }, // end options
        }, // end node fields
        required: ['id', 'parentOption', 'date', 'title', 'icon', 'leadIn', 'context', 'fields', 'options'], // required
        propertyOrdering: ['id', 'parentOption', 'date', 'title', 'icon', 'leadIn', 'context', 'fields', 'options'], // order
      }, // end node
    }, // end nodes
    sources: { type: 'ARRAY', items: { type: 'STRING', description: 'Author Name, Title of Real Scholarly Work' } }, // scholarly sources
    uncertainty: text, // uncertainty
  }, // end properties
  required: ['outcomeSummary', 'worldEvolution', 'nodes', 'sources', 'uncertainty'], // required
  propertyOrdering: ['outcomeSummary', 'worldEvolution', 'nodes', 'sources', 'uncertainty'], // order
}; // end RESPONSE_SCHEMA

// Outcome reports for every option of a generated tree, in one call
// (system.md, section 10). `option` is "<node id>:<option id>" as in the tree.
const OUTCOME_SCHEMA = { // Outcome reply shape → generateOutcomes
  type: 'OBJECT', // object
  properties: { // fields
    outcomes: { // one per option
      type: 'ARRAY', // array
      items: { // each
        type: 'OBJECT', // object
        properties: { // fields
          option: { type: 'STRING', description: 'The option key, e.g. "N1:opt1"' }, // option key (outcomeKey)
          headline: { type: 'STRING', description: '2-8 words' }, // headline
          immediate: { type: 'STRING', description: 'What the order sets in motion over the following days, and who carries it out or resists' }, // immediate effects
          reactions: { // reactions
            type: 'ARRAY', // array
            items: { // each
              type: 'OBJECT', // object
              properties: { // fields
                actor: { type: 'STRING', description: 'A government, faction, institution or person' }, // who
                reaction: text, // how
              }, // end fields
              required: ['actor', 'reaction'], // required
            }, // end item
          }, // end reactions
          attributeExplanation: { type: 'STRING', description: 'Why Stability, Economic Strength and War Support moved as they did' }, // stat explanation
          historicalComparison: { type: 'STRING', description: 'What actually happened at this point in real history, kept separate from the counterfactual' }, // real history
          lookingAhead: { type: 'STRING', description: '1-2 sentences leading into the next decision on this branch without revealing its options' }, // lead into next decision
          uncertainty: text, // uncertainty
          strategy: { // how well the option serves the nation (system.md section 10, rule 7)
            type: 'OBJECT', // object
            properties: { // fields
              rating: { type: 'INTEGER', description: '1 (poor) to 5 (excellent) for the nation\'s objectives' }, // 1-5
              reason: { type: 'STRING', description: 'Why, in 1-2 sentences' }, // why
            }, // end fields
            required: ['rating', 'reason'], // required
            propertyOrdering: ['rating', 'reason'], // order
          }, // end strategy
        }, // end fields
        required: ['option', 'headline', 'immediate', 'reactions', 'attributeExplanation', 'historicalComparison', 'lookingAhead', 'uncertainty', 'strategy'], // required
        propertyOrdering: ['option', 'headline', 'immediate', 'reactions', 'attributeExplanation', 'historicalComparison', 'lookingAhead', 'uncertainty', 'strategy'], // order
      }, // end item
    }, // end outcomes
  }, // end properties
  required: ['outcomes'], // required
}; // end OUTCOME_SCHEMA

// What really happened up to each listed date (history.md)
const HISTORY_SCHEMA = { // History reply shape → generateHistory
  type: 'OBJECT', // object
  properties: { // fields
    entries: { // one per date
      type: 'ARRAY', // array
      items: { // each
        type: 'OBJECT', // object
        properties: { // fields
          date: { type: 'STRING', description: 'YYYY-MM-DD, exactly as listed' }, // date
          headline: { type: 'STRING', description: '2-8 words' }, // headline
          description: { type: 'STRING', description: 'What really happened from 28 June 1914 up to this date' }, // description
          events: { // key events
            type: 'ARRAY', // array
            items: { // each
              type: 'OBJECT', // object
              properties: { date: { type: 'STRING', description: 'YYYY-MM-DD' }, event: text }, // date + event
              required: ['date', 'event'], // required
              propertyOrdering: ['date', 'event'], // order
            }, // end item
          }, // end events
          situation: { type: 'STRING', description: 'The real situation on this date, with nothing from after it' }, // situation
        }, // end fields
        required: ['date', 'headline', 'description', 'events', 'situation'], // required
        propertyOrdering: ['date', 'headline', 'description', 'events', 'situation'], // order
      }, // end item
    }, // end entries
    sources: { type: 'ARRAY', items: { type: 'STRING', description: 'Author Name, Title of Real Scholarly Work' } }, // sources
    uncertainty: text, // uncertainty
  }, // end properties
  required: ['entries', 'sources', 'uncertainty'], // required
  propertyOrdering: ['entries', 'sources', 'uncertainty'], // order
}; // end HISTORY_SCHEMA

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/; // YYYY-MM-DD check
const MAX_CHANGE = 20; // per attribute per option; the prompt asks for ~1-8

const str = (v, max = 1200) => (typeof v === 'string' ? v.trim().slice(0, max) : ''); // trimmed, length-capped string (or '')
const int = (v) => Math.max(-MAX_CHANGE, Math.min(MAX_CHANGE, Math.round(Number(v) || 0))); // integer clamped to ±MAX_CHANGE

// Check a parsed reply and turn it into storable nodes. Node ids are
// prefixed with `prefix` so they stay unique across generations; the first
// node hangs off `rootParentKey` (null for the start of the game).
// `minDate` is the current game date. Throws if the tree is unusable;
// smaller problems (unknown icons, dates out of order) are repaired.
function normalise(reply, { prefix, rootParentKey, minDate }) { // Validate/repair a tree reply → generateTree, server.js useCached, fill.js, pregenerate.js
  if (!reply || !Array.isArray(reply.nodes) || reply.nodes.length === 0) { // no nodes
    throw new Error('Reply has no decision nodes'); // reject
  } // end if

  const raw = new Map(); // AI id → raw node
  for (const n of reply.nodes) { // each node
    const id = str(n.id, 40); // its id
    if (!id || raw.has(id)) throw new Error(`Missing or duplicate node id "${id}"`); // missing/duplicate → reject
    raw.set(id, n); // store
  } // end loop

  const roots = [...raw.values()].filter((n) => !str(n.parentOption)); // nodes without parentOption
  if (roots.length !== 1) throw new Error(`Expected exactly one first decision, got ${roots.length}`); // need exactly one root

  const used = new Set(); // option keys already used
  const nodes = []; // output nodes
  // Breadth-first from the root, so parents are dated before children and
  // nodes that nothing leads to are dropped
  const queue = [{ n: roots[0], parentKey: rootParentKey, parentDate: minDate, parentOffHistory: false }]; // BFS queue from root
  while (queue.length) { // while queue
    const { n, parentKey, parentDate, parentOffHistory } = queue.shift(); // next node
    const id = `${prefix}${str(n.id, 40)}`; // prefixed id (g<genId>-)
    let date = ISO_DATE.test(str(n.date)) ? str(n.date) : parentDate; // valid date or parent's
    if (date < parentDate) date = parentDate; // never before parent

    const rawId = str(n.id, 40); // AI's own id
    // Option ids may come back bare ("opt1") or with their node ("N1:opt1")
    const optionId = (o, i) => (str(o.id, 60).replace(`${rawId}:`, '').replace(/:/g, '-') || `o${i + 1}`); // clean option id
    const options = (Array.isArray(n.options) ? n.options : []).slice(0, 4).map((o, i) => ({ // up to 4 options…
      id: optionId(o, i), // id
      title: str(o.title, 60) || `Option ${i + 1}`, // title
      icon: OPTION_ICONS.includes(o.icon) ? o.icon : 'star', // icon (fallback star)
      // null in trees made before options were marked
      historical: typeof o.historical === 'boolean' ? o.historical : null, // historical or null
      policy: str(o.policy), // policy
      objective: str(o.objective), // objective
      consequences: str(o.consequences), // consequences
      reasoning: str(o.reasoning), // reasoning
      // economicStrength in the prompt's format; `economy` in trees cached before it
      changes: { // changes
        stability: int(o.changes && o.changes.stability), // stability
        economy: int(o.changes && (o.changes.economicStrength ?? o.changes.economy)), // economy (accepts both names)
        warSupport: int(o.changes && o.changes.warSupport), // warSupport
      }, // end changes
      changeNotes: str(o.changeNotes), // notes
    })); // end options
    // At most one option is what really happened, and none once a branch has
    // left history
    let found = false; // historical option found?
    for (const o of options) { // each option
      if (o.historical === true && (found || parentOffHistory)) o.historical = false; // only first, and only on historical branches
      if (o.historical === true) found = true; // mark found
    } // end loop
    if (new Set(options.map((o) => o.id)).size !== options.length) { // duplicate option ids
      throw new Error(`Duplicate option ids in node "${n.id}"`); // reject
    } // end if
    if (options.length < 2) throw new Error(`Node "${n.id}" has fewer than 2 options`); // need ≥2 options

    const fields = (Array.isArray(n.fields) ? n.fields : []) // fields…
      .filter((f) => f && FIELDS[f.field] && Array.isArray(f.theories)) // valid field ids (FIELDS)
      .slice(0, 4) // max 4
      .map((f) => ({ // cleaned
        field: f.field, // field id
        theories: f.theories.slice(0, 3) // max 3 theories
          .map((t) => ({ name: str(t.name, 120), description: str(t.description, 400) })) // cleaned
          .filter((t) => t.name), // named only
      })) // end map
      .filter((f) => f.theories.length); // drop empty

    nodes.push({ // add node
      id, // prefixed id
      sourceId: str(n.id, 40), // the id as the AI wrote it (outcome reports use it)
      parentKey, // parentKey (optionKey format; walkTree)
      date, // date
      title: str(n.title, 80) || 'Decision', // title
      icon: OPTION_ICONS.includes(n.icon) ? n.icon : 'star', // icon
      leadIn: str(n.leadIn, 1500), // intro
      context: str(n.context, 1500), // question
      fields, // fields
      options, // options
    }); // end node

    for (const o of options) { // each option
      const key = `${rawId}:${o.id}`; // AI key "N1:a"
      for (const child of raw.values()) { // find its child
        if (str(child.parentOption) !== key) continue; // not this option's child
        if (used.has(key)) continue; // an option leads to at most one node
        used.add(key); // mark used
        queue.push({ n: child, parentKey: `${id}:${o.id}`, parentDate: date, parentOffHistory: parentOffHistory || o.historical === false }); // queue child with parentKey + off-history flag
      } // end children
    } // end options
  } // end BFS

  nodes[0].outcome = str(reply.outcomeSummary, 2000); // story so far on first node (game.js openEvent)
  nodes[0].leadIn = str(reply.worldEvolution, 2000) || nodes[0].leadIn; // world events as first node's intro

  return { // result
    nodes, // nodes
    // Plain strings in the prompt's format; { claim, source } in older cached trees
    sources: (Array.isArray(reply.sources) ? reply.sources : []) // sources…
      .map((s) => (typeof s === 'string' ? { claim: '', source: str(s, 300) } : { claim: str(s && s.claim, 400), source: str(s && s.source, 300) })) // string or {claim, source}
      .filter((s) => s.source) // named only
      .slice(0, 12), // max 12
    uncertainty: str(reply.uncertainty, 1500), // uncertainty
  }; // end result
} // end normalise

// Check an outcomes reply: { "<node id>:<option id>": report } for the
// option keys in `keys` (ids as the AI wrote them, without any prefix)
function normaliseOutcomes(reply, keys) { // Validate outcomes → generateOutcomes
  const wanted = new Set(keys); // expected keys
  const out = {}; // output
  for (const r of (reply && Array.isArray(reply.outcomes) ? reply.outcomes : [])) { // each report
    const key = str(r && r.option, 100); // its key
    if (!wanted.has(key) || out[key] || !str(r.headline) || !str(r.immediate)) continue; // skip unknown/duplicate/empty
    out[key] = { // cleaned report
      headline: str(r.headline, 100), // headline
      immediate: str(r.immediate), // immediate
      reactions: (Array.isArray(r.reactions) ? r.reactions : []) // reactions…
        .map((x) => ({ actor: str(x && x.actor, 100), reaction: str(x && x.reaction, 600) })) // cleaned
        .filter((x) => x.actor && x.reaction) // non-empty
        .slice(0, 4), // max 4
      attributeExplanation: str(r.attributeExplanation), // explanation
      historicalComparison: str(r.historicalComparison), // history
      lookingAhead: str(r.lookingAhead, 800), // ahead
      uncertainty: str(r.uncertainty, 1000), // uncertainty
      // 1-5 rating → server.js strategyOf (null in reports cached before ratings)
      strategy: r.strategy && Number(r.strategy.rating) ? { rating: Math.max(1, Math.min(5, Math.round(Number(r.strategy.rating)))), reason: str(r.strategy.reason, 500) } : null, // rating + reason, or null
    }; // end report
  } // end loop
  if (Object.keys(out).length === 0) throw new Error('Reply has no usable outcome reports'); // none usable → reject
  return out; // return
} // end normaliseOutcomes

// Check a history reply: { [date]: summary } for the dates asked for. Events
// dated after their entry are dropped, as a guard against giving away the future.
function normaliseHistory(reply, dates) { // Validate history → generateHistory
  const wanted = new Set(dates); // asked dates
  const out = {}; // output
  const sources = (reply && Array.isArray(reply.sources) ? reply.sources : []).map((x) => str(x, 300)).filter(Boolean).slice(0, 12); // shared sources
  for (const e of (reply && Array.isArray(reply.entries) ? reply.entries : [])) { // each entry
    const date = str(e && e.date, 10); // its date
    if (!wanted.has(date) || out[date] || !str(e.description) || !str(e.situation)) continue; // skip unknown/duplicate/empty
    out[date] = { // cleaned summary
      headline: str(e.headline, 100) || 'What Really Happened', // headline
      description: str(e.description), // description
      events: (Array.isArray(e.events) ? e.events : []) // events…
        .map((x) => ({ date: str(x && x.date, 10), event: str(x && x.event, 300) })) // cleaned
        .filter((x) => x.event && (!ISO_DATE.test(x.date) || x.date <= date)) // drop events after the date (no spoilers)
        .slice(0, 8), // max 8
      situation: str(e.situation), // situation
      sources, // sources
      uncertainty: str(reply.uncertainty, 1000), // uncertainty
    }; // end summary
  } // end loop
  if (Object.keys(out).length === 0) throw new Error('Reply has no usable historical summaries'); // none → reject
  return out; // return
} // end normaliseHistory

/* JUSTIFICATION DISABLED: EVALUATION_SCHEMA + normaliseEvaluation
// Feedback on a student's justification (ai/prompts/evaluate.md)
const CRITERIA = ['evidence', 'theory', 'consequences', 'perspectives']; // criteria ids (match CRITERIA in decisions.js)
const LEVELS = ['Beginning', 'Developing', 'Proficient', 'Excellent']; // level names by score band
const EVALUATION_SCHEMA = { // Feedback reply shape → evaluateJustification
  type: 'OBJECT', // object
  properties: { // fields
    score: { type: 'INTEGER', description: '0-100' }, // 0-100
    level: { type: 'STRING', enum: LEVELS }, // level
    summary: { type: 'STRING', description: '1-2 sentences on the reasoning as a whole' }, // summary
    criteria: { // criteria
      type: 'ARRAY', // array
      items: { // each
        type: 'OBJECT', // object
        properties: { // fields
          criterion: { type: 'STRING', enum: CRITERIA }, // which criterion
          rating: { type: 'INTEGER', description: '1-4' }, // 1-4
          comment: text, // comment
        }, // end fields
        required: ['criterion', 'rating', 'comment'], // required
        propertyOrdering: ['criterion', 'rating', 'comment'], // order
      }, // end item
    }, // end criteria
    strength: text, // strength
    improve: text, // tip
    correction: { type: 'STRING', description: 'A factual error to correct, or an empty string' }, // fact check
  }, // end properties
  required: ['score', 'level', 'summary', 'criteria', 'strength', 'improve', 'correction'], // required
  propertyOrdering: ['score', 'level', 'summary', 'criteria', 'strength', 'improve', 'correction'], // order
}; // end EVALUATION_SCHEMA

function normaliseEvaluation(reply) { // Validate feedback → evaluateJustification; result stored by server.js saveEvaluation
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0))); // clamp helper
  const criteria = CRITERIA.map((name) => { // each criterion…
    const c = (reply && Array.isArray(reply.criteria) ? reply.criteria : []).find((x) => x && x.criterion === name); // find it in reply
    return c && str(c.comment) ? { criterion: name, rating: clamp(c.rating, 1, 4), comment: str(c.comment, 400) } : null; // cleaned, or null if missing
  }); // end map
  if (!reply || !str(reply.summary) || criteria.includes(null)) throw new Error('Reply has no usable evaluation'); // missing parts → reject
  const score = clamp(reply.score, 0, 100); // score 0-100
  return { // result
    score, // score, shown on the feedback card
    level: LEVELS[score >= 85 ? 3 : score >= 65 ? 2 : score >= 40 ? 1 : 0], // level from score (not trusted from AI)
    summary: str(reply.summary, 600), // summary
    criteria, // criteria
    strength: str(reply.strength, 400), // strength
    improve: str(reply.improve, 400), // improve
    correction: str(reply.correction, 400), // correction
  }; // end result
} // end normaliseEvaluation
*/

// The learning report at the end of the game (ai/prompts/report.md): a
// short summary of the student's strategy. The score and rank come from the
// game (strategySummary in js/decisions.js), not the AI.
const REPORT_SCHEMA = { // Report reply shape → generateReport
  type: 'OBJECT', // object
  properties: { // fields
    headline: { type: 'STRING', description: '2-8 words' }, // headline
    scoreMeaning: { type: 'STRING', description: 'What the strategy score shows about the player as a strategist' }, // score meaning
    journey: { type: 'STRING', description: 'The player\'s overall strategy, as one connected course' }, // strategy summary
    strengths: { type: 'ARRAY', items: text }, // what went well
    nextSteps: { type: 'ARRAY', items: text }, // how to choose better
  }, // end properties
  required: ['headline', 'scoreMeaning', 'journey', 'strengths', 'nextSteps'], // required
  propertyOrdering: ['headline', 'scoreMeaning', 'journey', 'strengths', 'nextSteps'], // order
}; // end REPORT_SCHEMA

function normaliseReport(reply) { // Validate report → generateReport; shown by game.js renderReport
  const list = (v) => (Array.isArray(v) ? v.map((x) => str(x, 400)).filter(Boolean).slice(0, 3) : []); // cleaned list, max 3
  if (!reply || !str(reply.scoreMeaning)) throw new Error('Reply has no usable report'); // missing parts → reject
  return { // result
    headline: str(reply.headline, 120), // headline
    scoreMeaning: str(reply.scoreMeaning, 700), // score meaning
    journey: str(reply.journey, 700), // strategy summary
    strengths: list(reply.strengths), // strengths
    nextSteps: list(reply.nextSteps), // next steps
  }; // end result
} // end normaliseReport

module.exports = { // exports → generate.js, cache.js, fill.js, server.js
  RESPONSE_SCHEMA, OUTCOME_SCHEMA, HISTORY_SCHEMA, /* JUSTIFICATION DISABLED: EVALUATION_SCHEMA, */ REPORT_SCHEMA, // schemas
  normalise, normaliseOutcomes, normaliseHistory, /* JUSTIFICATION DISABLED: normaliseEvaluation, */ normaliseReport, // validators
}; // end exports
