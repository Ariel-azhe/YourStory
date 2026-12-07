/*
  tree.js

  Draws the student's decision tree on tree.html. The root is their nation;
  under it, each decision they have reached in the AI-generated tree
  (server.js) adds a row of its options, branching from the option chosen
  in the row above:

    chosen     - the option the student picked (lit)
    rejected   - the options they passed over (dimmed, dashed links)
    available  - options of the pending decision
    locked     - a placeholder for the next decision
    past       - an option picked on a path they left when they rejoined
                 the historical path (faded, but marked as picked)
    faded      - an option passed over on such a path

  The student's current position (the pending decision, or the last choice
  while the next one is still to come) is boxed and tagged "You are here".

  The tree stops at the first decision not yet made, so it grows as the
  student plays. A decision whose date the game clock (js/game.js) has not
  reached yet, or that the AI is still generating, stays hidden behind the
  placeholder. Clicking a node opens a detail panel. Choices are made on
  the map, where the student makes them.
*/

// Layout, in pixels
const NODE_W = 180; // width of a node (medallion + name plate)
const NODE_H = 104; // height of a node
const ROW = 150; // vertical distance between rows
const SPACING = 200; // horizontal distance between sibling options
const PAD = 60; // margin around the tree
const SIDE_PAD = 100; // ...wider at the sides, to keep clear of the date rulers
const MEDAL_MID = 28; // from a node's top to the middle of its medallion

const wrap = document.getElementById('canvas-wrap'); // scrolling container
const canvas = document.getElementById('canvas'); // positioned nodes layer
const links = document.getElementById('links'); // SVG connector layer
const detail = document.getElementById('detail'); // right-hand detail panel (tree.html)

const userId = getUserId(false); // this browser's id (getUserId, session.js)
let country = null; // player's nation (COUNTRIES)
let game = { nodes: [], made: [], gameDate: START_DATE, generating: false, error: null }; // game state; replaced by fetchGame result (server.js gameState)
let nodes = []; // laid-out nodes from buildTree (used by showDetail/scrollToFrontier)
let openKey = null; // key of node open in the detail panel

Promise.all([ // Load user + game together
  fetchUser(userId).catch(() => null), // user row (fetchUser, session.js)
  userId ? fetchGame(userId).catch(() => null) : null, // game state (fetchGame, session.js)
]).then(([user, loaded]) => { // both loaded
  country = user && COUNTRIES.find((c) => c.id === user.country); // their nation
  if (!country) { // none chosen
    window.location.replace('index.html#choose'); // back to landing
    return; // stop
  } // end if
  if (loaded) game = loaded; // use loaded game
  document.getElementById('nation-name').textContent = country.name; // header nation name
  render(); // draw tree (render)
  scrollToFrontier(); // scroll to "You are here" (scrollToFrontier)
  startTour('tree', [ // tree tour → startTour (tour.js)
    { target: '.here', title: 'Where you stand', text: 'The gold box marks your place: the decision waiting for you, or your latest choice.' }, // step: .here box
    { target: () => canvas.querySelector('.node.chosen:not([data-key="root"])') || canvas.querySelector('.node'), title: 'The road you took', text: '<strong>Gold</strong> your choices<br><strong>Dimmed</strong> roads not taken<br><strong>★ Best</strong> the strongest option on offer<br><strong>Faded</strong> an earlier path, if you were returned to history' }, // step: first chosen node
    { // step: date ruler
      target: () => { // left strip box…
        const r = rulerSides.getBoundingClientRect(); // …of #ruler-sides
        return { left: r.left, top: r.top, right: r.left + 76, bottom: r.bottom, width: 76, height: r.height }; // first 76px (strip width in style.css)
      }, // end target
      title: 'When it happened', text: 'The dates on each side line up with each row of decisions.' }, // text
    { target: () => canvas.querySelector('.node.chosen:not([data-key="root"])') || canvas.querySelector('.node'), title: 'Revisit a decision', text: 'Click any decision to reread its briefing, effects and verdict.' }, // step: detail panel
  ]); // end steps
}); // end load

// Turn the saved decisions into positioned nodes and the links between them.
// x is the node's centre relative to the root; row is its depth. Paths the
// student left when they rejoined the historical path (game.pastPaths)
// branch off as faded rows from where they part from the current path.
function buildTree() { // Saved game → nodes, links, rows, current-position box
  const { path: chosen, next } = walkTree(game.nodes, game.made); // current path + next node (walkTree, decisions.js)
  const pending = next && next.date <= game.gameDate ? next : null; // next only if its date has arrived

  // Every decision to draw, by the option key it grows from; current first
  const byParent = new Map(); // parentKey → decision node to draw
  const choices = new Map(); // decision id -> { current, past: Map(option id -> record) }
  const choiceOf = (id) => choices.get(id) || choices.set(id, { current: null, past: new Map() }).get(id); // get/create choices entry
  for (const { node, record } of chosen) { // each step on current path
    byParent.set(node.parentKey, node); // draw its decision under its parent option
    choiceOf(node.id).current = record; // record the current choice
  } // end loop
  if (pending) byParent.set(pending.parentKey, pending); // pending decision drawn too
  // A past path's later layers were reloaded with new ids when the student
  // rejoined, so a past decision with the same parent and title as a drawn
  // one is that decision
  for (const steps of game.pastPaths || []) { // each abandoned path (gameState.pastPaths, saved by rejoinHistory in server.js)
    const alias = new Map(); // old id → id drawn now
    for (const { node: saved, record } of steps) { // each step on it
      const [pid, oid] = saved.parentKey ? saved.parentKey.split(':') : []; // split parentKey "node:option"
      const parentKey = saved.parentKey ? `${alias.get(pid) || pid}:${oid}` : null; // parentKey translated to current ids
      const drawn = byParent.get(parentKey); // decision already drawn there?
      let node = { ...saved, parentKey }; // copy with translated parent
      if (drawn && drawn.title === saved.title) node = drawn; // same decision → reuse
      else if (!drawn) byParent.set(parentKey, node); // nothing there → draw the past one
      else continue; // different decision → skip
      alias.set(saved.id, node.id); // remember alias
      const c = choiceOf(node.id); // choices entry
      if (!c.current || c.current.choiceId !== record.choiceId) c.past.set(record.choiceId, record); // record past pick unless same as current
    } // end steps
  } // end paths

  const root = { key: 'root', kind: 'root', title: country.name, icon: 'star', row: 0, state: 'chosen', children: [] }; // root node = nation (star icon)
  const out = { nodes: [root], links: [], rows: [], here: [] }; // output: nodes, links, rows, here

  // A decision's row of options under `parent`; `onPath` is false once the
  // row belongs only to a past path
  function addRow(parent, decision, onPath) { // Draw one decision's options below `parent`, recursing down chosen/past options
    const c = choices.get(decision.id) || { current: null, past: new Map() }; // its records
    // The AI's best option(s), known once the decision is made (strategy from server.js strategyOf)
    const rated = [c.current, ...c.past.values()].find((r) => r && r.strategy); // a rated record for this decision
    const row = decision.options.map((option) => { // one node per option
      const past = c.past.get(option.id); // picked on a past path?
      let state; // node state
      if (c.current && c.current.choiceId === option.id) state = 'chosen'; // current choice → chosen
      else if (onPath && !c.current) state = 'available'; // undecided on path → available
      else if (past) state = 'past'; // past pick → past
      else state = onPath ? 'rejected' : 'faded'; // else rejected (path) / faded (past only)
      const node = { // node object
        key: `${decision.id}:${option.id}`, kind: 'option', decision, option, // key = optionKey format; links to decision + option
        record: state === 'chosen' ? c.current : past || null, // saved record (justification for detail)
        title: option.title, icon: option.icon, row: parent.row + 1, state, children: [], // title, icon, depth, state
        best: Boolean(rated && rated.strategy.best.includes(option.id)), // best option for the nation? (never shown before choosing)
      }; // end node
      out.nodes.push(node); // add node
      out.links.push({ from: parent, to: node, state }); // link from parent
      parent.children.push(node); // tree child
      return node; // return
    }); // end map
    out.rows.push(row); // add row (for exclusive markers)
    if (decision === pending) out.here = row; // pending decision → box this row

    row.forEach((node) => { // for each option in the row
      if (node.state !== 'chosen' && node.state !== 'past') return; // only chosen/past continue
      const child = byParent.get(node.key); // child decision (key = optionKey)
      if (child) addRow(node, child, node.state === 'chosen'); // recurse (onPath only if chosen)
      else if (node.state === 'chosen' && !pending) { // chosen leaf, nothing pending
        // Every decision reached so far is made: show where the next one will appear
        const placeholder = { key: 'next', kind: 'next', title: game.finished ? 'Simulation Complete' : 'Next Decision', icon: game.finished ? 'flag' : 'question', row: node.row + 1, state: 'locked', children: [] }; // placeholder "Next Decision" / "Simulation Complete" (game.finished)
        out.nodes.push(placeholder); // add
        out.links.push({ from: node, to: placeholder, state: 'locked' }); // link
        node.children.push(placeholder); // child
        out.here = [node]; // box the last choice
      } // end if
    }); // end forEach
  } // end addRow

  const first = byParent.get(null); // first decision
  if (first) addRow(root, first, true); // draw from root
  else { // no decision yet
    const placeholder = { key: 'next', kind: 'next', title: game.finished ? 'Simulation Complete' : 'Next Decision', icon: game.finished ? 'flag' : 'question', row: 1, state: 'locked', children: [] }; // placeholder under root
    out.nodes.push(placeholder); // add
    out.links.push({ from: root, to: placeholder, state: 'locked' }); // link
    root.children.push(placeholder); // child
  } // end else

  // Give every subtree the width it needs, so branches never overlap
  const width = (n) => (n.width = Math.max(SPACING, n.children.reduce((sum, c) => sum + width(c), 0))); // subtree width = sum of children (min SPACING)
  const place = (n, x) => { // assign x positions
    n.x = x; // centre
    let left = x - n.children.reduce((sum, c) => sum + c.width, 0) / 2; // leftmost child start
    n.children.forEach((c) => { // each child
      place(c, left + c.width / 2); // centre in its slot
      left += c.width; // next slot
    }); // end children
  }; // end place
  width(root); // compute widths
  place(root, 0); // place from x=0
  return out; // return layout
} // end buildTree

function render() { // Draw tree, links, ruler, current box, status
  const tree = buildTree(); // layout (buildTree)
  nodes = tree.nodes; // keep for clicks

  const minX = Math.min(...nodes.map((n) => n.x)); // leftmost x
  const maxX = Math.max(...nodes.map((n) => n.x)); // rightmost x
  const maxRow = Math.max(...nodes.map((n) => n.row)); // deepest row
  const width = maxX - minX + NODE_W + SIDE_PAD * 2; // canvas width (+SIDE_PAD for rulers)
  const height = maxRow * ROW + NODE_H + PAD * 2; // canvas height
  const left = (n) => n.x - minX + SIDE_PAD; // node left px
  const top = (n) => n.row * ROW + PAD; // node top px

  canvas.style.width = `${width}px`; // size canvas
  canvas.style.height = `${height}px`; // size canvas
  links.setAttribute('width', width); // size SVG
  links.setAttribute('height', height); // size SVG

  // Right-angled connectors: down from the parent, across, down into the child
  links.innerHTML = tree.links.map(({ from, to, state }) => { // SVG paths for links
    const px = left(from) + NODE_W / 2; // parent centre x
    const cx = left(to) + NODE_W / 2; // child centre x
    const childTop = top(to); // child top
    const midY = childTop - 22; // elbow y
    return `<path class="link ${state}" d="M${px} ${top(from) + NODE_H} V${midY} H${cx} V${childTop}" />`; // path: down, across, down
  }).join(''); // join

  canvas.querySelectorAll('.node, .exclusive, .here').forEach((el) => el.remove()); // clear old nodes/markers/box
  renderRuler(rowDates(tree, maxRow), (row) => top({ row }) + MEDAL_MID); // date rulers (rowDates → renderRuler), y = medallion middle

  // Box the student's current position: the pending decision's options, or
  // the last option chosen while the next decision is still to come
  if (tree.here.length) { // has a current position
    const box = document.createElement('div'); // box element
    box.className = 'here'; // CSS .here ("You are here" via ::before)
    const x0 = Math.min(...tree.here.map(left)); // leftmost node
    box.style.left = `${x0 - 12}px`; // x
    box.style.top = `${top(tree.here[0]) - 12}px`; // y
    box.style.width = `${Math.max(...tree.here.map(left)) - x0 + NODE_W + 24}px`; // width
    box.style.height = `${NODE_H + 24}px`; // height
    canvas.appendChild(box); // add
  } // end if

  nodes.forEach((n) => { // each node
    const el = document.createElement('button'); // button
    el.type = 'button'; // type
    el.className = `node ${n.state}${n.best ? ' best' : ''}${n.key === openKey ? ' open' : ''}`; // state class (+ open)
    el.dataset.key = n.key; // key for clicks
    el.style.left = `${left(n)}px`; // x
    el.style.top = `${top(n)}px`; // y
    el.style.width = `${NODE_W}px`; // width
    el.innerHTML = `<span class="medal">${iconSvg(n.icon)}</span><span class="plate">${n.title}</span>`; // medallion (iconSvg, icons.js) + plate
    canvas.appendChild(el); // add
  }); // end forEach

  // Mutually exclusive marker between neighbouring options, as in HOI4
  tree.rows.forEach((row) => { // each row
    row.slice(1).forEach((n, i) => { // neighbours
      const mark = document.createElement('span'); // "exclusive" marker
      mark.className = 'exclusive'; // class
      mark.title = 'Mutually exclusive'; // tooltip
      mark.style.left = `${(left(row[i]) + left(n)) / 2 + NODE_W / 2}px`; // between neighbours
      mark.style.top = `${top(n) + 84}px`; // y
      canvas.appendChild(mark); // add
    }); // end neighbours
  }); // end rows

  const pending = pendingDecision(game.nodes, game.made, game.gameDate); // due decision (pendingDecision, decisions.js)
  const next = nextDecision(game.nodes, game.made); // next decision (nextDecision)
  let status = 'All current decisions made'; // default status
  if (game.finished) status = 'Simulation complete · your learning report is on the map'; // finished (gameState.finished)
  else if (game.historyEnd) status = 'End of this decision tree'; // off-history end (gameState.historyEnd)
  else if (pending) status = `Paused, decision waiting: ${pending.title}`; // decision waiting
  else if (!next && game.error) status = 'The AI could not prepare your next decision; retry from the map'; // AI failed (gameState.error)
  else if (!next) status = 'The AI is preparing your next decision'; // AI generating
  document.getElementById('bar-status').textContent = `${formatGameDate(game.gameDate)} · ${status}`; // status bar text (formatGameDate)
} // end render

// The date each row of the tree stands for: the game's start for the root,
// the decision's date for a row of options (the current path's when a past
// path shares the row), and the next decision's date for the placeholder
function rowDates(tree, maxRow) { // Date for each row → renderRuler
  const rows = Array.from({ length: maxRow + 1 }, () => null); // one slot per row
  rows[0] = { date: START_DATE, kind: 'start' }; // row 0 = START_DATE (decisions.js)
  const onPath = ['chosen', 'rejected', 'available']; // states on current path
  tree.nodes.filter((n) => n.kind === 'option').forEach((n) => { // option nodes
    const current = onPath.includes(n.state); // on current path?
    if (!rows[n.row] || (current && rows[n.row].kind === 'past')) { // empty slot, or current replaces past
      rows[n.row] = { date: n.decision.date, kind: current ? 'decision' : 'past' }; // that decision's date
    } // end if
  }); // end forEach
  const placeholder = tree.nodes.find((n) => n.kind === 'next'); // placeholder node
  const next = nextDecision(game.nodes, game.made); // next decision (nextDecision)
  if (placeholder && next && !rows[placeholder.row]) rows[placeholder.row] = { date: next.date, kind: 'next' }; // placeholder row = next decision date
  return rows; // return rows
} // end rowDates

// A mark on each side ruler (above the tree) and a faint guide line across
// (behind it), level with each row; they stay at the window's edges and
// follow the tree when it scrolls
const rulerSides = document.getElementById('ruler-sides'); // side strips layer above tree (tree.html)
const rulerLines = document.getElementById('ruler-lines'); // guide lines layer behind tree
let rulerMarks = []; // [{y, r}] for placeRuler

function renderRuler(rows, yOf) { // Draw ruler marks for each row
  const month = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); // "2 Jul" formatter
  const label = (r) => `<span class="ruler-label">
    ${r.kind === 'start' ? '<span class="ruler-tag">Start</span>' : r.kind === 'next' ? '<span class="ruler-tag">Next</span>' : ''}
    <span class="ruler-day">${month(r.date)}</span><span class="ruler-year">${r.date.slice(0, 4)}</span></span>`; // day + year
  rulerMarks = rows.map((r, row) => (r ? { y: yOf(row), r } : null)).filter(Boolean); // rows with dates → y positions
  rulerSides.innerHTML = rulerMarks.map(({ r }) => `<div class="ruler-mark ${r.kind}">${label(r)}<span></span>${label(r)}</div>`).join(''); // side labels (left, spacer, right)
  rulerLines.innerHTML = rulerMarks.map(({ r }) => `<div class="ruler-mark ${r.kind}"><span class="ruler-line"></span></div>`).join(''); // dashed guide lines
  placeRuler(); // align (placeRuler)
} // end renderRuler

function placeRuler() { // Move marks with the tree's scroll
  const offset = canvas.getBoundingClientRect().top - rulerSides.getBoundingClientRect().top; // canvas offset vs fixed layer
  [rulerSides, rulerLines].forEach((layer) => layer.querySelectorAll('.ruler-mark').forEach((el, i) => { // both layers' marks
    el.style.transform = `translateY(${offset + rulerMarks[i].y}px)`; // shift to row y
  })); // end
} // end placeRuler

wrap.addEventListener('scroll', placeRuler); // follow scroll
window.addEventListener('resize', placeRuler); // follow resize

// Bring the student's current position into view (the boxed row), or the
// newest row when nothing is boxed
function scrollToFrontier() { // Scroll .here (or newest row) into view
  let targets = Array.from(canvas.querySelectorAll('.here')); // box element(s)
  if (!targets.length) { // none
    const maxRow = Math.max(...nodes.map((n) => n.row)); // deepest row
    targets = Array.from(canvas.querySelectorAll('.node')).filter((el) => nodes.find((n) => n.key === el.dataset.key).row === maxRow); // its nodes
  } // end if
  const rect = targets[0].getBoundingClientRect(); // first box
  const lastRect = targets[targets.length - 1].getBoundingClientRect(); // last box
  const wrapRect = wrap.getBoundingClientRect(); // viewport
  wrap.scrollLeft += (rect.left + lastRect.right) / 2 - (wrapRect.left + wrapRect.width / 2); // centre horizontally
  wrap.scrollTop += lastRect.bottom - wrapRect.bottom + PAD; // bottom into view
} // end scrollToFrontier

// ---------- Detail panel ----------

function showDetail(key) { // Fill detail panel for a node
  const n = nodes.find((node) => node.key === key); // find node
  if (!n) return; // unknown
  openKey = key; // remember open
  canvas.querySelectorAll('.node').forEach((el) => el.classList.toggle('open', el.dataset.key === key)); // highlight open node

  const q = (sel) => detail.querySelector(sel); // panel query helper
  q('.medal').innerHTML = iconSvg(n.icon); // icon (iconSvg)
  q('.detail-title').textContent = n.title; // title
  q('.detail-error').textContent = ''; // clear error
  q('.choose').hidden = n.state !== 'available'; // choose button only for available

  q('.detail-changes').innerHTML = ''; // clear chips
  // JUSTIFICATION DISABLED: q('.detail-why').hidden = true; // hide justification

  if (n.kind === 'root') { // root node
    q('.detail-date').textContent = 'June 1914'; // date
    q('.detail-question').textContent = ''; // no question
    q('.detail-text').textContent = country.summary; // nation blurb
    q('.detail-state').textContent = `Your nation · Led by ${country.leader}`; // leader
  } else if (n.kind === 'next') { // placeholder
    q('.detail-date').textContent = ''; // no date
    q('.detail-question').textContent = ''; // no question
    const next = nextDecision(game.nodes, game.made); // next decision
    q('.detail-text').textContent = game.finished // text by situation
      ? 'You have finished the simulation. Read your learning report from the Report button on the map.' // finished
      : game.historyEnd // off-history end
      ? 'This is the end of the current decision tree for your path.' // end text
      : next // next known
      ? `Your next decision comes up on ${formatGameDate(next.date)}. Move time forward on the map to reach it.` // date
      : game.error // AI failed
        ? 'The AI could not prepare your next decision. Go back to the map to try again.' // failed text
        : 'The AI is simulating what happens next. Your next decision will appear here once it is ready.'; // generating text
    q('.detail-state').textContent = 'Locked'; // state label
  } else { // option node
    q('.detail-date').textContent = `${formatGameDate(n.decision.date)} · ${n.decision.title}`; // date · decision title
    q('.detail-question').textContent = n.decision.context; // decision question
    q('.detail-text').textContent = [n.option.policy, n.option.objective].filter(Boolean).join(' '); // policy + objective
    q('.detail-changes').innerHTML = Object.keys(STAT_LABELS).map((key) => { // change chips (STAT_LABELS, stats.js)
      const v = n.option.changes[key] || 0; // change value
      return `<span class="chip ${v > 0 ? 'up' : v < 0 ? 'down' : 'flat'}">${STAT_LABELS[key]} ${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)}</span>`; // chip
    }).join(''); // join
    /* JUSTIFICATION DISABLED: show the student's justification
    const why = q('.detail-why'); // justification block
    why.hidden = !n.record || !n.record.justification; // hide if none
    why.querySelector('span').textContent = n.record ? n.record.justification : ''; // student's justification (record from decisions table)
    */
    q('.detail-state').textContent = { // state label…
      chosen: n.record && `Chosen on ${formatDate(n.record.decidedAt)}`, // chosen (formatDate below)
      past: n.record && `Chosen on ${formatDate(n.record.decidedAt)} on an earlier path, before you rejoined the historical path`, // past path
      faded: 'Not taken (earlier path)', // faded
      rejected: 'Not taken', // rejected
      available: 'Available. Choosing it rules out the other options in this row.', // available
    }[n.state]; // pick by state
    const strategy = n.record && n.record.strategy; // its rating if it was picked (strategyOf, server.js)
    const notes = [n.best && `Best option for ${country.name}`, strategy && `Strategy ${strategy.points}/100: ${strategy.reason}`]; // verdict lines
    q('.detail-state').textContent = [q('.detail-state').textContent, ...notes].filter(Boolean).join(' · '); // add to state label
  } // end if

  detail.dataset.state = n.state; // panel colour by state
  detail.hidden = false; // show
} // end showDetail

function formatDate(sqlUtc) { // SQL UTC timestamp → local date
  return new Date(sqlUtc.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { // parse as UTC
    day: 'numeric', // day
    month: 'short', // month
    year: 'numeric', // year
  }); // end options
} // end formatDate

canvas.addEventListener('click', (e) => { // click a node
  const el = e.target.closest('.node'); // which node
  if (el && !dragMoved) showDetail(el.dataset.key); // not a drag → showDetail
}); // end click

detail.querySelector('.close').addEventListener('click', () => { // close button
  detail.hidden = true; // hide panel
  openKey = null; // forget open
  canvas.querySelectorAll('.node.open').forEach((el) => el.classList.remove('open')); // unhighlight
}); // end close

// ---------- Click-and-drag panning ----------

let drag = null; // drag start
let dragMoved = false; // moved? (blocks node click)

wrap.addEventListener('mousedown', (e) => { // mouse down
  if (e.button !== 0) return; // left only
  drag = { x: e.clientX, y: e.clientY, left: wrap.scrollLeft, top: wrap.scrollTop }; // start point + scroll
  dragMoved = false; // not moved
}); // end mousedown

window.addEventListener('mousemove', (e) => { // dragging
  if (!drag) return; // not dragging
  const dx = e.clientX - drag.x; // dx
  const dy = e.clientY - drag.y; // dy
  if (Math.abs(dx) + Math.abs(dy) > 4) { // >4px → drag
    dragMoved = true; // moved
    wrap.classList.add('dragging'); // grab cursor
  } // end if
  wrap.scrollLeft = drag.left - dx; // pan x
  wrap.scrollTop = drag.top - dy; // pan y
}); // end mousemove

window.addEventListener('mouseup', () => { // release
  drag = null; // end drag
  wrap.classList.remove('dragging'); // cursor
}); // end mouseup
