/*
  game.js

  The game loop on the map page: the clock, the event window for a
  pending decision, and the alert icon it shrinks to when set aside.

  Decisions come from the AI-generated tree (server.js, ai/generate.js).
  Time moves one game day each time the student presses the proceed arrow
  beside the date, or, with Auto switched on, one day per DAY_MS while the
  map is open; Skip jumps straight to the next decision's date. When the
  clock reaches that date it stops: the event window opens, proceed is
  shown as unavailable (pressing it brings up a reminder), and Auto waits,
  until they choose and confirm a choice; the window
  then turns into the historical outcome of that choice, with a Continue
  button. Outcomes are written by the AI for every option of a tree when the
  tree is made (server.js), so they are usually ready at once; until one
  arrives, the consequences written in the tree stand in for it. Closing the window without choosing minimises it
  to an alert icon beside the decision tree button; the icon, or the
  reminder, reopens it. An off-history path that reaches the end of the saved
  tree stops there, and the window shows what really happened up to that date.

  While the AI is still generating the next decision the clock also waits,
  and the page polls the server until it is ready (or offers a retry if
  generation failed). The date is saved every few game days.
*/

const DAY_MS = 1000; // real time per game day
const SAVE_EVERY = 7; // game days between saves
const POLL_MS = 4000; // how often to check on a generation in progress
// JUSTIFICATION DISABLED: const FEEDBACK_POLL_MS = 1500; // ...and on feedback the student is waiting for

// The strategist rank in the top-right panel: the strategy score, how close
// the student's choices came to the best option for their nation
// (strategySummary in js/decisions.js)
function renderRank(game) { // Draw rank panel → called from setGame below
  const el = document.querySelector('#player .rank'); // rank block in #player (map.html)
  if (!el) return; // not on this page
  const j = strategySummary(game.made, game.pastPaths); // score/rank (strategySummary, decisions.js)
  const grading = game.made.some((m) => m.outcomeStatus === 'pending' && !isRejoined(m)); // a choice still being rated?
  el.querySelector('.rank-score').textContent = j.count ? j.score : '–'; // score or dash
  el.querySelector('.rank-title').textContent = j.rank; // rank title (RANKS)
  // Progress through the current rank towards the next one
  const top = j.next ? j.next.min : 100; // next rank's min (or 100)
  el.querySelector('.rank-bar span').style.width = `${j.count ? Math.round(((j.score - j.rankMin) / (top - j.rankMin)) * 100) : 0}%`; // bar width = progress within this rank
  el.querySelector('.rank-note').textContent = grading // note text…
    ? 'Weighing your choice…' // while rating
    : !j.count // nothing rated yet
      ? 'Make a decision to earn your first score' // first-score hint
      : `Best choice ${j.best} of ${j.count} · ${j.next ? `${j.next.min - j.score} to ${j.next.title}` : 'highest rank'}`; // best picks · points to next rank
  el.classList.toggle('grading', grading); // pulse while grading (CSS)
} // end renderRank
const MINIMISED_KEY = 'yourstory.minimisedDecision'; // localStorage: decision set aside
const AUTO_KEY = 'yourstory.autoTime'; // localStorage: Auto on/off
const REMINDER_MS = 5000; // how long the "decide first" reminder stays up

const treeButton = document.getElementById('tree-button'); // map toolbar → tree.html
const eventEl = document.getElementById('event'); // event window (decision/outcome/history/report views)
const alertEl = document.getElementById('event-alert'); // minimised-decision icon
const clockEl = document.getElementById('clock'); // clock bar
const proceedEl = clockEl.querySelector('.clock-proceed'); // ▶ one day
const autoEl = clockEl.querySelector('.clock-auto'); // Auto toggle
const skipEl = clockEl.querySelector('.clock-skip'); // Skip to next decision
const reminderEl = document.querySelector('.clock-reminder'); // "decide first" bubble

treeButton.querySelector('.medal').innerHTML = iconSvg('tree'); // tree icon (iconSvg, icons.js)
alertEl.querySelector('.medal').innerHTML = iconSvg('alert'); // alert icon

// AI text goes into innerHTML, so escape it
function esc(value) { // Escape HTML (AI text → innerHTML)
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); // replace & < > " ' with entities
} // end esc

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0'); // +3 / −2 / ±0 formatter

// Small coloured chips for an option's attribute changes
function changeChips(changes) { // HTML chips for stat changes (STAT_LABELS, stats.js)
  return Object.keys(STAT_LABELS).map((key) => { // one per attribute
    const n = (changes || {})[key] || 0; // change value
    const tone = n > 0 ? 'up' : n < 0 ? 'down' : 'flat'; // colour class
    return `<span class="chip ${tone}" data-stat="${key}">${STAT_LABELS[key]} ${signed(n)}</span>`; // chip HTML (signed)
  }).join(''); // join
} // end changeChips

// Remember across reloads which decision the student set aside
function minimised() { // Read set-aside decision id
  try { // storage may be blocked
    return localStorage.getItem(MINIMISED_KEY); // saved id
  } catch { // blocked
    return null; // none
  } // end try
} // end minimised

function autoSaved() { // Read Auto setting
  try { // try
    return localStorage.getItem(AUTO_KEY) === 'on'; // on?
  } catch { // blocked
    return false; // off
  } // end try
} // end autoSaved

function saveAuto(on) { // Save Auto setting
  try { // try
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off'); // save
  } catch { // blocked
    // Auto just resets to off next visit
  } // end try
} // end saveAuto

function setMinimised(id) { // Save/clear set-aside decision id
  try { // try
    if (id) localStorage.setItem(MINIMISED_KEY, id); // save id
    else localStorage.removeItem(MINIMISED_KEY); // or clear
  } catch { // blocked
    // Not remembered; the event just opens again on the next visit
  } // end try
} // end setMinimised

// `onStats` is called with the nation's current attributes whenever they change
async function startGame(userId, { onStats } = {}) { // Run the map-page game → called by map.js; onStats feeds map.js statsFor
  let game; // current game state (server.js gameState)
  try { // try
    game = await fetchGame(userId); // GET /game (fetchGame, session.js)
  } catch { // failed
    clockEl.querySelector('.clock-note').textContent = 'Could not load your game'; // error note in clock
    clockEl.hidden = false; // show clock
    return; // stop
  } // end try
  // A game at its very start (new, or reset) gets the whole tour again
  if (game.made.length === 0 && game.gameDate === START_DATE && !(game.pastPaths || []).length) resetTours(); // fresh save → replay tutorial (resetTours, tour.js)

  let gameDate = game.gameDate; // local clock date (may run ahead of saved)
  let unsaved = 0; // days since last save
  let auto = autoSaved(); // Auto on? (autoSaved)
  let reminderTimer = null; // reminder hide timer
  let pollTimer = null; // poll timer (setGame)
  let shown = null; // id of the decision the event window / alert is for
  let current = null; // decision currently filled into the event window

  const options = eventEl.querySelector('.event-options'); // option list in decision view
  const result = eventEl.querySelector('.event-result'); // error/result line
  const closeLink = eventEl.querySelector('.event-close'); // bottom button: Decide later / Continue / Close / Try again
  const justifyEl = eventEl.querySelector('.event-justify'); // justification form (display:contents)
  // JUSTIFICATION DISABLED: const justifyText = justifyEl.querySelector('textarea'); // justification textarea
  let selected = null; // option button picked but not yet justified
  const decisionView = eventEl.querySelector('.event-decision'); // decision view
  const outcomeView = eventEl.querySelector('.event-outcome'); // outcome view
  const historyView = eventEl.querySelector('.event-history'); // history view (off-history end)
  const reportView = eventEl.querySelector('.event-report'); // learning report view
  const reportButton = document.getElementById('report-button'); // Report button on toolbar
  let reportOpen = false; // the learning report is on screen
  let reportRead = false; // ...and has been closed since the page loaded
  let historyOpen = false; // the summary is on screen
  let historyRead = false; // and has been closed since the page loaded
  let outcomeFor = null; // { node, option } while the outcome view is shown

  const next = () => nextDecision(game.nodes, game.made); // next undecided decision (nextDecision, decisions.js)
  const pending = () => pendingDecision(game.nodes, game.made, gameDate); // due decision (pendingDecision, decisions.js)
  // Time waits while a decision is due or the next one does not exist yet
  const blocked = () => Boolean(pending() || !next()); // clock paused?

  function setGame(updated) { // Take new state from the server; poll if anything pending
    game = updated; // store
    if (game.gameDate > gameDate) gameDate = game.gameDate; // server date ahead → jump forward
    if (onStats) onStats(game.stats); // tell map.js new stats (statsFor)
    clearTimeout(pollTimer); // cancel old poll
    const shownRecord = (outcomeFor && recordFor(outcomeFor.node.id)) || {}; // record of the outcome on screen (recordFor)
    const feedbackPending = false; // JUSTIFICATION DISABLED: was shownRecord.evaluationStatus === 'pending' (tutor feedback still being written)
    const reportPending = game.finished && (!game.report || game.report.status === 'pending'); // finished, report not written yet (requestReport, server.js)
    const ratingPending = game.made.some((m) => m.outcomeStatus === 'pending'); // a strategy rating still being written (rank panel)
    if (game.generating || feedbackPending || reportPending || ratingPending || (game.historyEnd && game.historyEnd.status === 'pending')) { // anything AI-pending → poll
      const wait = POLL_MS; // JUSTIFICATION DISABLED: was feedbackPending ? FEEDBACK_POLL_MS : POLL_MS
      pollTimer = setTimeout(() => { // schedule poll
        fetchGame(userId).then(setGame).catch(() => { // GET /game → setGame again
          pollTimer = setTimeout(() => fetchGame(userId).then(setGame).catch(() => {}), wait); // one retry after a network error
        }); // end catch
      }, wait); // end setTimeout
    } // end if
    if (outcomeFor) renderOutcome(); // outcome open → refresh (renderOutcome)
    if (reportOpen) renderReport(); // report open → refresh (renderReport)
    renderRank(game); // rank panel (renderRank)
    update(); // clock/windows (update)
  } // end setGame

  function save() { // Save clock date to server
    unsaved = 0; // reset counter
    saveProgress(userId, gameDate).catch(() => {}); // PUT /progress (saveProgress, session.js)
  } // end save

  function openEvent(decision) { // Open decision window for a node (from update / alert)
    current = decision; // remember decision
    reminderEl.hidden = true; // hide reminder
    eventEl.querySelector('.event-date').textContent = formatGameDate(decision.date); // date
    eventEl.querySelector('#event-title').textContent = decision.title; // title
    const story = [decision.outcome, decision.leadIn].filter(Boolean); // story so far: outcome + leadIn (AI tree)
    eventEl.querySelector('.event-story').innerHTML = story.map((p) => `<p>${esc(p)}</p>`).join(''); // story paragraphs (esc)
    eventEl.querySelector('.event-prompt').textContent = decision.context; // question
    const clips = placeFields(decision); // field tabs per option (placeFields)
    options.innerHTML = decision.options.map((o, i) => `
      <div class="option-row">
        <button type="button" class="event-option" data-choice="${esc(o.id)}">
          <span class="medal small">${iconSvg(o.icon)}</span>
          <span>
            <strong>${esc(o.title)}</strong>
            <span>${esc(o.policy)}</span>
            <span class="option-objective">${esc(o.objective)}</span>
            <span class="chips">${changeChips(o.changes)}</span>
          </span>
        </button>
        <div class="field-clips">${clips[i].map(fieldClip).join('')}</div>
      </div>`).join(''); // join
    result.innerHTML = ''; // clear result
    resetJustify(); // clear justification (resetJustify)
    renderSources(game.generations[decision.generationId]); // sources (renderSources)
    eventEl.querySelector('.event-tree').hidden = true; // hide tree link
    closeLink.textContent = 'Decide later'; // button label
    closeLink.classList.remove('primary'); // normal style
    outcomeFor = null; // not an outcome
    decisionView.hidden = false; // show decision view
    outcomeView.hidden = true; // hide outcome
    historyView.hidden = true; // hide history
    reportView.hidden = true; // hide report
    eventEl.setAttribute('aria-labelledby', 'event-title'); // a11y
    alertEl.hidden = true; // hide alert
    setMinimised(null); // not minimised (setMinimised)
    eventEl.hidden = false; // show window
    eventEl.scrollTop = 0; // scroll top
    startTour('decision', [ // decision tour → startTour (tour.js)
      { target: '#event', title: 'A decision reaches your desk', text: 'Read the briefing: <strong>what happened</strong>, <strong>who is pushing you</strong> and <strong>what you must decide</strong>.' }, // step: window
      { target: '.event-options', title: 'Weigh your options', text: 'Each option shows <strong>what it does</strong>, <strong>what it aims for</strong> and its effect on your <strong>stability, economy and war support</strong> (green up, red down).' }, // step: options
      clips.some((c) => c.length) && { target: '.field-clips:not(:empty)', title: 'Think like a scholar', text: 'Open these tabs for theories from <strong>economics, politics, sociology, psychology and history</strong> that bear on this choice.' }, // step: field tabs (only if any)
      { target: closeLink, title: 'No need to rush', text: '<strong>Decide later</strong> puts the briefing aside. Time waits for you.' }, // step: Decide later
      { target: '.event-options', title: 'Make your choice', text: 'Pick the course you would take, then press <strong>Submit decision</strong>.' }, // step: choose
    ]); // end steps
  } // end openEvent

  // Which option each academic field hangs from. Fields belong to the whole
  // decision, so this is an estimate: the option sharing the most words with
  // the field's theories, or else the one with the fewest fields so far.
  // Returns a list of fields for each option.
  function placeFields(decision) { // Assign each field to the option it best matches
    const words = (text) => new Set(String(text).toLowerCase().match(/[a-z]{5,}/g) || []); // words of 5+ letters
    const optionWords = decision.options.map((o) => words(`${o.title} ${o.policy} ${o.objective}`)); // each option's words
    const placed = decision.options.map(() => []); // fields per option
    for (const f of decision.fields || []) { // each field (AI decision.fields)
      const theory = words(f.theories.map((t) => `${t.name} ${t.description}`).join(' ')); // theory words
      const score = (i) => [...optionWords[i]].filter((w) => theory.has(w)).length - placed[i].length; // overlap minus fields already there
      const best = decision.options.reduce((b, _, i) => (score(i) > score(b) ? i : b), 0); // best option
      placed[best].push(f); // add
    } // end loop
    return placed; // return
  } // end placeFields

  // A coloured tab hanging from a choice, with its number of theories; only
  // one opens at a time
  function fieldClip(f) { // Field tab HTML (<details>), FIELDS labels (decisions.js)
    const n = f.theories.length; // number of theories
    return `
      <details class="field" name="fields" data-field="${esc(f.field)}">
        <summary title="${n} ${n === 1 ? 'theory' : 'theories'}">${esc(FIELDS[f.field] || f.field)}<span class="field-count">${n}</span></summary>
        <ul>${f.theories.map((t) => `
          <li><strong>${esc(t.name)}</strong><span>${esc(t.description)}</span></li>`).join('')}
        </ul>
      </details>`;
  }

  // The AI's sources and uncertainties for the layers this decision came from
  function renderSources(gen) { // AI sources + uncertainty for a decision (gameState.generations)
    const el = eventEl.querySelector('.event-sources'); // sources block
    const sources = (gen && gen.sources) || []; // list
    const uncertainty = (gen && gen.uncertainty) || ''; // uncertainty text
    el.hidden = !sources.length && !uncertainty; // hide if empty
    el.querySelector('.sources-body').innerHTML = // fill body
      (uncertainty ? `<p>${esc(uncertainty)}</p>` : '') + // uncertainty paragraph (esc)
      (sources.length ? `<ul>${sources.map((s) => `<li><strong>${esc(s.source)}</strong>${s.claim ? ` — ${esc(s.claim)}` : ''}</li>`).join('')}</ul>` : '') + // source list
      `<p class="sources-note">Suggested by the AI${gen && gen.model ? ` (${esc(gen.model)})` : ''}; check before citing.</p>`; // disclaimer + model
  } // end renderSources

  // Close the event window; if the decision is still open, keep it as an icon
  function closeEvent() { // Close button / Escape behaviour
    eventEl.hidden = true; // hide window
    if (reportOpen) { // closing the report
      reportOpen = false; // not open
      reportRead = true; // don't auto-reopen
      closeLink.disabled = false; // re-enable button
      closeLink.classList.remove('primary'); // normal style
      return; // stop
    } // end report
    if (historyOpen) { // closing history view
      historyOpen = false; // not open
      historyRead = true; // don't auto-reopen
      closeLink.disabled = false; // re-enable
      closeLink.classList.remove('primary'); // normal style
      update(); // refresh (update)
      return; // stop
    } // end history
    if (outcomeFor) { // closing an outcome (Continue)
      // Continue after an outcome: a decision due the same day opens next
      outcomeFor = null; // leave outcome
      update(); // next decision may open (update)
      return; // stop
    } // end outcome
    const p = pending(); // due decision?
    if (p) { // yes → minimise it
      alertEl.title = `Decision waiting: ${p.title}`; // alert tooltip
      alertEl.hidden = false; // show alert icon
      setMinimised(p.id); // remember across reloads (setMinimised)
    } // end if
  } // end closeEvent

  function showReminder(text, action) { // Show clock bubble with optional button
    reminderEl.querySelector('p').textContent = text; // message
    const button = reminderEl.querySelector('button'); // its button
    button.textContent = action; // button label
    button.hidden = !action; // no label → hidden
    reminderEl.hidden = false; // show
    clearTimeout(reminderTimer); // reset timer
    reminderTimer = setTimeout(() => { reminderEl.hidden = true; }, REMINDER_MS); // auto-hide after REMINDER_MS
  } // end showReminder

  // Reflect the date and any waiting decision in the clock, badge and window
  function update() { // Sync clock, buttons, alert, windows with state
    const p = pending(); // due decision
    const n = next(); // next decision
    clockEl.querySelector('.clock-date').textContent = formatGameDate(gameDate); // date text (formatGameDate)
    let note = 'Press ▶ to advance'; // default note
    if (game.finished) note = 'Simulation complete'; // finished
    else if (game.historyEnd) note = 'End of this decision tree'; // off-history end
    else if (p) note = 'Paused · decide first'; // decision waiting
    else if (!n && game.error) note = 'Next decision not ready'; // AI failed
    else if (!n) note = 'Preparing the next decision…'; // AI generating
    else if (auto) note = `Auto · next event ${formatGameDate(n.date)}`; // auto running
    else note = `Next event ${formatGameDate(n.date)}`; // normal
    clockEl.querySelector('.clock-note').textContent = note; // set note
    clockEl.classList.toggle('paused', blocked()); // paused style
    clockEl.classList.toggle('waiting', !n); // waiting style
    clockEl.classList.toggle('auto', auto); // auto style
    proceedEl.setAttribute('aria-disabled', String(blocked())); // ▶ disabled when blocked
    proceedEl.title = p ? 'Make your decision first' : !n ? 'Waiting for the next decision' : 'Proceed one day'; // ▶ tooltip
    skipEl.hidden = !n || Boolean(p); // Skip only when a next decision exists and none due
    autoEl.setAttribute('aria-pressed', String(auto)); // Auto pressed state
    clockEl.hidden = false; // show clock
    treeButton.querySelector('.badge').hidden = !p; // tree badge when decision waiting

    if (!n && game.error) { // generation failed
      showReminder('Your next decision is not ready yet.', 'Try again'); // reminder with Try again (→ retryGeneration)
      clearTimeout(reminderTimer); // stays up until retried
    } else if (!p && reminderEl.querySelector('button').textContent === 'Try again') { // recovered → hide stale Try-again reminder
      reminderEl.hidden = true; // hide
    } // end if

    if (game.historyEnd && !outcomeFor && !historyRead) openHistory(); // off-history end → history view (openHistory)
    reportButton.hidden = !game.finished; // Report button after finishing
    if (game.finished && !outcomeFor && !reportRead && !reportOpen) openReport(); // finished → open report once (openReport)
    if (p && shown !== p.id && !outcomeFor) { // new due decision
      shown = p.id; // remember
      if (minimised() === p.id) { // set aside before?
        alertEl.title = `Decision waiting: ${p.title}`; // alert tooltip
        alertEl.hidden = false; // show icon only
      } else { // else
        openEvent(p); // open window (openEvent)
      } // end if
    } // end if
    if (!p) alertEl.hidden = true; // no decision → no alert
  } // end update

  // The learning report at the end of the game: the overall justification
  // score and rank first (from the game), then the AI's assessment of what
  // they show (ai/prompts/report.md)
  function openReport() { // Show learning-report view
    reportOpen = true; // flag open
    decisionView.hidden = true; // hide decision
    outcomeView.hidden = true; // hide outcome
    historyView.hidden = true; // hide history
    reportView.hidden = false; // show report
    alertEl.hidden = true; // hide alert
    eventEl.querySelector('.event-tree').hidden = false; // "View tree" link
    eventEl.setAttribute('aria-labelledby', 'report-title'); // a11y title
    renderReport(); // fill (renderReport)
    eventEl.hidden = false; // show window
    eventEl.scrollTop = 0; // scroll top
  } // end openReport

  function renderReport() { // Fill learning report (gameState.report from server.js requestReport)
    const state = game.report || { status: 'pending' }; // status (pending default)
    const r = state.report; // report JSON (normaliseReport, ai/schema.js)
    const st = strategySummary(game.made, game.pastPaths); // game's own strategy score/rank (strategySummary)
    const country = document.querySelector('.player-name').textContent; // nation name (set by map.js setupPlayer)
    reportView.querySelector('.report-kicker').textContent = `${formatGameDate(gameDate)} · Learning report · ${country}`; // kicker line
    reportView.querySelector('#report-title').textContent = r && r.headline ? r.headline : 'Your Learning Report'; // headline
    closeLink.classList.add('primary'); // button style
    closeLink.disabled = state.status === 'pending'; // can't close while pending
    closeLink.textContent = state.status === 'error' ? 'Try again' : 'Close'; // error → Try again (retryReport)

    const top = st.next ? st.next.min : 100; // next rank min
    let html = `<section class="report-lead">
      <span class="feedback-score">${st.count ? st.score : '–'}</span>
      <div>
        <h3>Overall strategy score</h3>
        <div class="rank-title">${esc(st.rank)}</div>
        <div class="rank-bar"><span style="width: ${st.count ? Math.round(((st.score - st.rankMin) / (top - st.rankMin)) * 100) : 0}%"></span></div>
        <div class="rank-note">Best choice ${st.best} of ${st.count}${st.next ? ` · ${st.next.min - st.score} to ${esc(st.next.title)}` : ' · highest rank'}</div>
      </div>
    </section>`; // end lead
    if (!r) { // no report yet
      html += state.status === 'error' // error…
        ? '<p>Your learning report could not be written just now.</p>' // …message
        : '<p class="outcome-status"><span class="loading">Your examiners are reviewing all your decisions…</span></p>'; // …or loading
      reportView.querySelector('.report-body').innerHTML = html; // show
      return; // stop
    } // end if
    const list = (items) => `<ul class="report-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`; // bullet list helper
    html += `<p>${esc(r.scoreMeaning)}</p>
      <section><h3>Your strategy</h3><p>${esc(r.journey)}</p></section>
      ${r.strengths.length ? `<section><h3>What went well</h3>${list(r.strengths)}</section>` : ''}
      ${r.nextSteps.length ? `<section><h3>What to do better</h3>${list(r.nextSteps)}</section>` : ''}
      <p class="sources-note">Written by the AI${state.model ? ` (${esc(state.model)})` : ''}; your teacher may see it differently.</p>`;
    reportView.querySelector('.report-body').innerHTML = html; // show
  } // end renderReport

  // What really happened up to the date this off-history path ended
  function openHistory() { // Show history view
    historyOpen = true; // flag open
    decisionView.hidden = true; // hide decision
    outcomeView.hidden = true; // hide outcome
    reportView.hidden = true; // hide report
    historyView.hidden = false; // show history
    alertEl.hidden = true; // hide alert
    eventEl.querySelector('.event-tree').hidden = false; // tree link
    eventEl.setAttribute('aria-labelledby', 'history-title'); // a11y
    renderHistory(); // fill (renderHistory)
    eventEl.hidden = false; // show
  } // end openHistory

  function renderHistory() { // Fill history view (gameState.historyEnd from server.js historyEnd)
    const h = game.historyEnd; // history state
    const r = h.summary; // summary JSON (normaliseHistory, ai/schema.js)
    historyView.querySelector('.history-kicker').textContent = `${formatGameDate(h.date)} · What really happened`; // kicker
    historyView.querySelector('#history-title').textContent = r ? r.headline : 'What Really Happened'; // headline
    closeLink.classList.add('primary'); // button style
    closeLink.disabled = h.status === 'pending'; // disabled while pending
    closeLink.textContent = h.status === 'error' ? 'Try again' : h.rejoinDate ? 'Rejoin history' : 'Continue'; // Try again / Rejoin history (→ retryHistory) / Continue
    const body = historyView.querySelector('.history-body'); // body element
    if (!r) { // no summary yet
      body.innerHTML = h.status === 'error' // error…
        ? '<p>The historical summary is not ready yet.</p>' // …message
        : '<p class="outcome-status"><span class="loading">Looking up what really happened…</span></p>'; // …or loading
      return; // stop
    } // end if
    const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? formatGameDate(d) : d); // format ISO dates only
    const next = h.rejoinDate // rejoin note
      ? ` When you continue, you rejoin the real course of events on ${formatGameDate(h.rejoinDate)} and play on from there.` // text
      : ''; // none
    body.innerHTML = `<p class="history-intro">You have reached the end of this decision tree. Your path left real history along the way; this is what actually happened up to this date.${esc(next)}</p>
      <p>${esc(r.description)}</p>
      ${r.events.length ? `<section><h3>Key events</h3><ul class="history-events">${r.events.map((e) => `
        <li><span class="history-date">${esc(day(e.date))}</span><span>${esc(e.event)}</span></li>`).join('')}</ul></section>` : ''}
      <section><h3>The real situation on this date</h3><p>${esc(r.situation)}</p></section>
      ${r.sources.length || r.uncertainty ? `<details class="outcome-uncertainty"><summary>Sources and uncertainty</summary>
        ${r.sources.length ? `<ul class="outcome-sources">${r.sources.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${r.uncertainty ? `<p>${esc(r.uncertainty)}</p>` : ''}
        <p class="sources-note">Written by the AI${h.model ? ` (${esc(h.model)})` : ''}; check before citing.</p></details>` : ''}`;
  } // end renderHistory

  const recordFor = (decisionId) => game.made.find((m) => m.decisionId === decisionId); // record for a decision id in game.made

  // Turn the window into the outcome of the choice just made; setGame()
  // with the updated game then fills it in
  function showOutcome(node, option) { // Switch window to outcome view
    outcomeFor = { node, option }; // remember (renderOutcome reads it)
    decisionView.hidden = true; // hide decision
    reportView.hidden = true; // hide report
    outcomeView.hidden = false; // show outcome
    eventEl.setAttribute('aria-labelledby', 'outcome-title'); // a11y
    eventEl.querySelector('.event-tree').hidden = false; // tree link
    closeLink.textContent = 'Continue'; // button → Continue
    closeLink.classList.add('primary'); // primary style
    eventEl.scrollTop = 0; // scroll top
  } // end showOutcome

  // The AI's outcome report when it has arrived; until then (or if it
  // fails) the consequences already written for the option in the tree
  function renderOutcome() { // Fill outcome view (outcome from server.js outcomeFor)
    const { node, option } = outcomeFor; // chosen node/option
    const record = recordFor(node.id) || {}; // its record (recordFor)
    const report = record.outcomeStatus === 'done' ? record.outcome : null; // AI outcome report if done

    outcomeView.querySelector('.outcome-kicker').textContent = `${formatGameDate(node.date)} · Outcome of ${option.title}`; // kicker
    outcomeView.querySelector('#outcome-title').textContent = report ? report.headline : option.title; // headline or option title

    // Attribute changes with the values before and after
    const after = game.stats; // stats after (gameState.stats)
    outcomeView.querySelector('.outcome-chips').innerHTML = Object.keys(STAT_LABELS).map((key) => { // chips with before → after
      const n = option.changes[key] || 0; // change
      const tone = n > 0 ? 'up' : n < 0 ? 'down' : 'flat'; // tone
      return `<span class="chip ${tone}">${STAT_LABELS[key]} ${signed(n)} <span class="chip-values">${after[key] - n} → ${after[key]}</span></span>`; // chip HTML
    }).join(''); // join

    const section = (title, body) => (body ? `<section><h3>${title}</h3>${body}</section>` : ''); // section helper
    const para = (text) => (text ? `<p>${esc(text)}</p>` : ''); // paragraph helper
    const n = next(); // next decision
    // What the simulation says happened afterwards on this branch: the lead-in
    // of the next decision, written with the tree
    const afterwards = n && n.parentKey === `${node.id}:${option.id}` ? [n.outcome, n.leadIn].filter(Boolean).join(' ') : ''; // next decision's intro if it follows this option (optionKey format)
    const gen = game.generations[node.generationId] || {}; // generation info
    const sources = gen.sources || []; // its sources

    let html = strategyCard(record) /* JUSTIFICATION DISABLED: + feedbackCard(record) */ + (report // strategy card + report text…
      ? para(report.immediate) + // immediate effects
        section('Reactions', report.reactions.length ? `<ul class="outcome-reactions">${report.reactions.map((r) => // reactions list
          `<li><strong>${esc(r.actor)}</strong> ${esc(r.reaction)}</li>`).join('')}</ul>` : '') // reaction item
      : para(option.consequences)); // fallback: tree's consequences
    html += section('The history behind this option', para(option.reasoning)) + // real facts, people or precedents the option is based on (option.reasoning in the tree)
      section('What happened next', para(afterwards)) + // what happened next
      // The report's lead-in usually restates "What happened next", so only
      // when that is missing (e.g. the next layers are still being made)
      (report && report.lookingAhead && !afterwards ? `<p class="outcome-ahead">${esc(report.lookingAhead)}</p>` : ''); // lookingAhead only if no "next" text

    // Sources and uncertainties, from the tree and the outcome report
    const uncertainty = [report && report.uncertainty, gen.uncertainty].filter(Boolean); // uncertainty from report + tree
    if (sources.length || uncertainty.length) { // anything to show
      html += `<details class="outcome-uncertainty"><summary>Sources and uncertainty</summary>
        ${sources.length ? `<ul class="outcome-sources">${sources.map((x) => `<li>${esc(x.source)}${x.claim ? ` — ${esc(x.claim)}` : ''}</li>`).join('')}</ul>` : ''}
        ${uncertainty.map(para).join('')}
        <p class="sources-note">Written by the AI${record.outcomeModel ? ` (${esc(record.outcomeModel)})` : gen.model ? ` (${esc(gen.model)})` : ''}; check before citing.</p>
      </details>`;
    } // end if
    outcomeView.querySelector('.outcome-body').innerHTML = html; // fill body

    const status = outcomeView.querySelector('.outcome-status'); // status line
    const notes = []; // notes
    if (record.outcomeStatus === 'pending') notes.push('<span class="loading">Your advisers are writing the full report…</span>'); // outcome still being written
    if (game.finished) notes.push('This was your final decision. Continue to read your learning report.'); // final decision → report next
    else if (game.historyEnd) notes.push('Continue to see what really happened up to now.'); // off-history end
    else if (!n && !game.error) notes.push('The simulation is working out what happens next. Time moves on once your next decision is ready.'); // generating
    else if (n) notes.push(`Your next decision comes up on ${formatGameDate(n.date)}.`); // next date
    status.innerHTML = notes.map((t) => `<span>${t}</span>`).join(''); // show notes

    if (record.outcomeStatus !== 'pending' /* JUSTIFICATION DISABLED: && record.evaluationStatus !== 'pending' */) { // rating finished
      startTour('outcome', [ // outcome tour → startTour
        { target: '#event .outcome-chips', title: 'Your decision takes effect', text: 'See <strong>how your nation changed</strong> and <strong>how the other powers reacted</strong>.' }, // step: chips
        record.strategy && { target: '#event .strategy', title: 'How good was that move?', text: 'Your advisers\' verdict:<br><strong>100</strong> you picked the best move on offer<br><strong>Less</strong> they name the stronger option and why' }, // step: strategy card (if rated)
        // JUSTIFICATION DISABLED: record.evaluationStatus === 'done' && { target: '#event .feedback:not(.strategy)', title: 'Your tutor\'s feedback', text: 'Your reasoning, scored out of 100. Read the tip to sharpen the next one.' }, // step: feedback card (if done)
        { target: '#event .event-tree', title: 'Your record is growing', text: 'This decision is now in your <strong>decision tree</strong>.' }, // step: tree link
        { // step: rank
          target: '#player .rank', // rank panel
          // Above the decision window, which can overlap the panel
          before: () => document.getElementById('player').classList.add('tour-lift'), // lift rank above window (CSS .tour-lift)
          after: () => document.getElementById('player').classList.remove('tour-lift'), // drop it after
          title: 'Your rank has updated', // title
          text: 'Your rank is the average of your strategy scores. Choices that <strong>build on each other</strong> score highest. When the crisis ends, you get a <strong>learning report</strong>.', // text
        }, // end step
      ]); // end steps
    } // end if
  } // end renderOutcome

  // The strategy verdict on the choice just made: its points (100 = the best
  // option on offer for the nation) and why, with the stronger option if
  // there was one (strategy from server.js strategyOf)
  function strategyCard(record) { // → renderOutcome
    const s = record.strategy; // { rating, reason, points, best, bestTitle, bestReason }
    if (!s) return ''; // not rated (yet): renderOutcome's status line says it is coming
    const best = s.points === 100; // picked the best option?
    const country = document.querySelector('.player-name').textContent; // nation name (map.js setupPlayer)
    return `<section class="feedback strategy">
      <div class="feedback-head">
        <span class="feedback-score">${s.points}</span>
        <div><h3>Your strategy · ${best ? `Best choice for ${esc(country)}` : 'Not the best choice'}</h3><p>${esc(s.reason)}</p></div>
      </div>
      ${best ? '' : `<p><strong>Stronger option: ${esc(s.bestTitle)}.</strong> ${esc(s.bestReason)}</p>`}
    </section>`; // ↑ card HTML (feedback styles in style.css)
  } // end strategyCard

  /* JUSTIFICATION DISABLED: tutor feedback card + its retry button
  // The AI's feedback on the justification just written: a score, a rating
  // per criterion (ai/prompts/evaluate.md) and advice, written in a few
  // seconds while the student reads the outcome
  function feedbackCard(record) { // Feedback card HTML for a record (evaluation from server.js evaluateDecision)
    if (!record.evaluationStatus) return ''; // never asked → none
    if (record.evaluationStatus === 'pending') { // still grading
      return '<section class="feedback"><span class="loading">Your tutor is reading your justification…</span></section>'; // loading text
    } // end if
    const e = record.evaluation; // evaluation (normaliseEvaluation shape)
    if (record.evaluationStatus !== 'done' || !e) { // failed
      return '<section class="feedback"><p>Feedback on your justification could not be written just now.</p>' + // message…
        '<button type="button" class="feedback-retry">Try again</button></section>'; // …+ retry (→ retryEvaluation)
    } // end if
    const line = (label, text, cls = '') => (text ? `<p class="${cls}"><strong>${label}</strong> ${esc(text)}</p>` : ''); // labelled line helper
    return `<section class="feedback">
      <div class="feedback-head">
        <span class="feedback-score">${e.score}</span>
        <div><h3>Your reasoning · ${esc(e.level)}</h3><p>${esc(e.summary)}</p></div>
      </div>
      <ul class="feedback-criteria">${e.criteria.map((c) => `<li>
        <span class="feedback-name">${CRITERIA[c.criterion]} <span class="feedback-dots" aria-label="${c.rating} out of 4">${'●'.repeat(c.rating)}${'○'.repeat(4 - c.rating)}</span></span>
        ${esc(c.comment)}</li>`).join('')}</ul>
      ${line('Strength:', e.strength)}${line('To improve:', e.improve)}${line('Fact check:', e.correction, 'feedback-fix')}
      <p class="sources-note">Feedback by the AI${record.evaluationModel ? ` (${esc(record.evaluationModel)})` : ''}; your teacher may see it differently.</p>
    </section>`;
  } // end feedbackCard

  outcomeView.addEventListener('click', async (e) => { // clicks in outcome view
    const button = e.target.closest('.feedback-retry'); // retry button?
    if (!button || !outcomeFor) return; // ignore other clicks
    button.disabled = true; // block double click
    try { // try
      setGame(await retryEvaluation(userId, outcomeFor.node.id)); // POST /evaluate (retryEvaluation, session.js) → setGame
    } catch { // failed
      button.disabled = false; // re-enable
    } // end try
  }); // end listener
  */

  // Picking an option only selects it; the student then confirms it with
  // Submit decision (or picks another option).
  function selectOption(button) { // Select (not yet save) an option; show the confirm buttons
    selected = button; // remember
    options.querySelectorAll('.event-option').forEach((b) => b.classList.toggle('selected', b === button)); // highlight it
    justifyEl.hidden = !button; // show/hide form
    if (!button) return; // deselect → stop
    /* JUSTIFICATION DISABLED: name the option in the label, focus the textarea
    const option = current.options.find((o) => o.id === button.dataset.choice); // option data
    justifyEl.querySelector('.justify-choice').textContent = option.title; // "You chose …"
    justifyText.focus(); // focus textarea
    */
    justifyEl.querySelector('.justify-submit').focus(); // focus Submit decision
    /* JUSTIFICATION DISABLED: justification tutorial step
    startTour('justify', [{ // justify tour → startTour
      target: justifyEl, // target form
      title: 'Explain your choice (optional)', // title
      text: 'Writing a reason is <strong>optional</strong>, but your tutor gives feedback on it. Strong reasons use:<br><strong>Evidence</strong> from the briefing and country files<br><strong>Theory</strong> from the related topics<br><strong>Consequences</strong> and trade-offs<br><strong>Perspectives</strong> of other powers', // text
    }]); // end steps
    */
  } // end selectOption

  function resetJustify() { // Clear justification form
    selected = null; // nothing selected
    // JUSTIFICATION DISABLED: justifyText.value = ''; // empty text
    justifyEl.querySelectorAll('button, textarea').forEach((c) => { c.disabled = false; }); // re-enable controls
    justifyEl.hidden = true; // hide form
  } // end resetJustify

  options.addEventListener('click', (e) => { // click an option
    const button = e.target.closest('.event-option'); // which button
    if (!button || !current || button.disabled) return; // ignore if none/disabled
    selectOption(button); // select it
  }); // end click

  justifyEl.querySelector('.justify-cancel').addEventListener('click', () => { // Cancel
    selectOption(null); // deselect
  }); // end cancel

  justifyEl.addEventListener('submit', async (e) => { // Submit decision → save it
    e.preventDefault(); // no reload
    if (!selected || !current) return; // need an option
    const button = selected; // chosen button
    const option = current.options.find((o) => o.id === button.dataset.choice); // option data
    const buttons = options.querySelectorAll('button'); // option buttons
    const controls = justifyEl.querySelectorAll('button, textarea'); // form controls
    buttons.forEach((b) => { b.disabled = true; }); // lock options
    controls.forEach((c) => { c.disabled = true; }); // lock form
    let updated; // server response
    try { // try
      // The server checks the decision's date has come, so save it first
      unsaved = 0; // counter reset
      await saveProgress(userId, gameDate); // PUT /progress first (server checks decision date)
      updated = await makeDecision(userId, current.id, option.id /* JUSTIFICATION DISABLED: , justifyText.value.trim() */); // POST /decisions (makeDecision, session.js)
    } catch (err) { // failed
      result.textContent = `Could not save your decision (${err.message}).`; // show error
      buttons.forEach((b) => { b.disabled = false; }); // unlock
      controls.forEach((c) => { c.disabled = false; }); // unlock
      return; // stop
    } // end try
    showOutcome(current, option); // switch to outcome view (showOutcome)
    setGame(updated); // apply state; starts polling (setGame)
  }); // end submit

  closeLink.addEventListener('click', async () => { // bottom button click
    if (reportOpen && game.report && game.report.status === 'error') { // report failed
      closeLink.disabled = true; // lock
      try { // try
        setGame(await retryReport(userId)); // POST /report (retryReport) → setGame
      } catch { // failed
        closeLink.disabled = false; // unlock
      } // end try
      return; // stop
    } // end if
    const h = historyOpen && game.historyEnd; // history view state
    if (h && (h.status === 'error' || h.rejoinDate)) { // history failed, or rejoin offered
      closeLink.disabled = true; // lock
      try { // try
        const updated = await retryHistory(userId, h.status !== 'error'); // POST /history (retryHistory): rejoin unless retrying
        if (h.status !== 'error') { // was a rejoin
          // Back on the historical path, earlier in time
          gameDate = updated.gameDate; // clock rewound by server (rejoinHistory)
          closeEvent(); // close window
        } // end if
        setGame(updated); // apply state
        historyRead = false; // a later off-history ending shows its own summary
      } catch { // failed
        closeLink.disabled = false; // unlock
      } // end try
      return; // stop
    } // end if
    closeEvent(); // else close (closeEvent)
  }); // end click
  eventEl.querySelector('.event-x').addEventListener('click', closeEvent); // × button closes

  alertEl.addEventListener('click', () => { // alert icon click
    const p = pending(); // due decision
    if (p) openEvent(p); // reopen it (openEvent)
  }); // end click

  function advance() { // Move clock one day
    gameDate = addDays(gameDate, 1); // +1 day (addDays, decisions.js)
    unsaved += 1; // count unsaved
    if (unsaved >= SAVE_EVERY || pending()) save(); // save every SAVE_EVERY days or on reaching a decision
    update(); // refresh (update)
  } // end advance

  // Proceed is never truly disabled, so a press while time is held can
  // explain why it is not moving
  proceedEl.addEventListener('click', () => { // ▶ click
    const p = pending(); // due decision
    if (game.historyEnd) { // off-history end
      showReminder('You have reached the end of this decision tree.', 'Read what really happened'); // explain
      return; // stop
    } // end if
    if (p) showReminder(`Time cannot move on until you decide: ${p.title}.`, 'Open decision'); // decision waiting → explain
    else if (!next() && !game.error) showReminder('Your next decision is still being prepared. Time moves on once it is ready.', ''); // generating → explain
    else if (next()) advance(); // else +1 day (advance)
  }); // end click

  skipEl.addEventListener('click', () => { // Skip click
    const n = next(); // next decision
    if (!n || pending()) return; // none or already due
    gameDate = n.date; // jump to its date
    save(); // save (save)
    update(); // refresh → opens decision (update)
  }); // end click

  reminderEl.querySelector('button').addEventListener('click', async (e) => { // reminder button
    if (e.target.textContent === 'Try again') { // Try again → retry generation
      reminderEl.hidden = true; // hide
      try { // try
        setGame(await retryGeneration(userId)); // POST /generate (retryGeneration) → setGame
      } catch { // failed
        showReminder('Could not reach the server.', 'Try again'); // explain
      } // end try
      return; // stop
    } // end if
    if (game.finished) { // finished
      reminderEl.hidden = true; // hide
      openReport(); // open report
      return; // stop
    } // end if
    if (game.historyEnd) { // off-history end
      historyRead = false; // allow reopen
      reminderEl.hidden = true; // hide
      update(); // update → openHistory
      return; // stop
    } // end if
    const p = pending(); // due decision
    if (p) openEvent(p); // open it
  }); // end click

  reportButton.addEventListener('click', openReport); // Report button → openReport

  autoEl.addEventListener('click', () => { // Auto toggle
    auto = !auto; // flip
    saveAuto(auto); // remember (saveAuto)
    update(); // refresh
  }); // end click

  // With Auto on, one game day per tick, unless time is held
  setInterval(() => { // Auto ticker
    if (auto && !blocked()) advance(); // advance unless blocked
  }, DAY_MS); // every DAY_MS

  window.addEventListener('pagehide', () => { // page closing
    if (unsaved) save(); // save unsaved days
  }); // end pagehide

  setGame(game); // first render with loaded state
} // end startGame
