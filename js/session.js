/*
  session.js

  Identifies the student's browser. There are no accounts yet, so each
  browser gets a random id kept in localStorage; the server stores the
  student's name, chosen nation, decision tree and game date against it.
*/

const USER_KEY = 'yourstory.userId'; // localStorage key holding this browser's id

// Returns this browser's user id, creating one if `create` is set
function getUserId(create) { // Get (or create) user id → called by landing.js, map.js, tree.js
  let id = null; // no id yet
  try { // storage may be blocked
    id = localStorage.getItem(USER_KEY); // read saved id
  } catch { // blocked storage
    // Storage blocked: fall through and make a session-only id
  }
  if (!id && create) { // none saved and caller wants one
    id = crypto.randomUUID(); // random UUID (server checks UUID format in handleApi)
    try { // try to remember it
      localStorage.setItem(USER_KEY, id); // save id
    } catch { // storage blocked
      // Selection still saves; it just won't be remembered on reload
    }
  }
  return id; // return id or null
} // end getUserId

// A different name on this browser gets a save of its own: a new id, and the
// last save's set-aside decision forgotten (the tour replays on any fresh save)
function newUserId() { // Fresh save id → landing.js submit when the name changes
  const id = crypto.randomUUID(); // random UUID
  try { // storage may be blocked
    localStorage.setItem(USER_KEY, id); // remember it
    localStorage.removeItem('yourstory.minimisedDecision'); // game.js MINIMISED_KEY
  } catch { // blocked storage
    // Session-only id
  }
  return id; // new id
} // end newUserId

// Fetch the stored user record, or null if this browser has none
async function fetchUser(id) { // GET /api/users/:id → server.js handleApi; used by landing.js, map.js, tree.js
  if (!id) return null; // no id → no user
  const res = await fetch(`/api/users/${id}`); // request user row
  return res.ok ? res.json() : null; // parsed {id,name,country,selectedAt} or null
} // end fetchUser

// The game for this user's nation: { gameDate, nodes, made, stats,
// generating, error, generations } (see gameState in server.js)
async function fetchGame(id) { // GET /game → server.js gameState(); used by game.js startGame/setGame, tree.js
  const res = await fetch(`/api/users/${id}/game`); // request game state
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error message from server
  return res.json(); // parsed game state
} // end fetchGame

// Record a choice; resolves to the
// updated game, whose next layers may still be generating
async function makeDecision(id, decisionId, choiceId /* JUSTIFICATION DISABLED: , justification */) { // POST /decisions → server.js handler saves, evaluateDecision, ensureGeneration; used by game.js
  const res = await fetch(`/api/users/${id}/decisions`, { // request
    method: 'POST', // create
    headers: { 'Content-Type': 'application/json' }, // JSON body
    body: JSON.stringify({ decisionId, choiceId /* JUSTIFICATION DISABLED: , justification */ }), // decision, option
  }); // end options
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // 409/400 message (wrong decision, empty justification…)
  return res.json(); // new game state
} // end makeDecision

// Try again after the AI failed to generate the next decision
async function retryGeneration(id) { // POST /generate → server.js deletes failed generation, ensureGeneration; game.js Retry button
  const res = await fetch(`/api/users/${id}/generate`, { method: 'POST' }); // request
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error
  return res.json(); // new game state
} // end retryGeneration

// Ask again for a historical summary that could not be written, or with
// `rejoin` put the student back on the historical path
async function retryHistory(id, rejoin = false) { // POST /history → server.js rejoinHistory (rejoin) or retry requestHistory; game.js history view
  const res = await fetch(`/api/users/${id}/history`, { // request
    method: 'POST', // post
    headers: { 'Content-Type': 'application/json' }, // JSON body
    body: JSON.stringify({ rejoin }), // rejoin flag
  }); // end options
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error
  return res.json(); // new game state
} // end retryHistory

/* JUSTIFICATION DISABLED: retry tutor feedback (POST /evaluate)
// Ask again for feedback on a justification that could not be written
async function retryEvaluation(id, decisionId) { // POST /evaluate → server.js evaluateDecision again; game.js feedback-card retry
  const res = await fetch(`/api/users/${id}/evaluate`, { // request
    method: 'POST', // post
    headers: { 'Content-Type': 'application/json' }, // JSON body
    body: JSON.stringify({ decisionId }), // which decision
  }); // end options
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error
  return res.json(); // new game state
} // end retryEvaluation
*/

// Ask again for a learning report that could not be written
async function retryReport(id) { // POST /report → server.js deleteReport + requestReport; game.js report "Try again"
  const res = await fetch(`/api/users/${id}/report`, { method: 'POST' }); // request
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error
  return res.json(); // new game state
} // end retryReport

// Save the game date; the server may hold it back (see server.js).
// keepalive lets the save finish while the page is closing.
async function saveProgress(id, gameDate) { // PUT /progress → server.js setProgress (clamped); game.js save()
  const res = await fetch(`/api/users/${id}/progress`, { // request
    method: 'PUT', // update
    headers: { 'Content-Type': 'application/json' }, // JSON body
    body: JSON.stringify({ gameDate }), // new clock date
    keepalive: true, // survive page close
  }); // end options
  if (!res.ok) throw new Error((await res.json()).error || res.statusText); // error
  return (await res.json()).gameDate; // date the server accepted
} // end saveProgress
