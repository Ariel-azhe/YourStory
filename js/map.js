/*
  map.js

  Inlines assets/europe-1914.svg into #map so its territories can be styled
  on hover, sizes the map larger than the window (so it opens zoomed in and
  scrolls), and adds click-and-drag panning, a hover tooltip, and a country
  panel that slides out on the left when a territory is clicked.

  The student's chosen nation (stored by the landing page, see server.js)
  gets a persistent border and the map opens centred on it. Students who
  have not chosen a nation yet are sent back to the landing page.

  The game clock, event window and decision alerts live in js/game.js.
*/

// How far the map is zoomed relative to "just covers the screen"
const ZOOM = 1.6; // zoom factor → sizeMap

const NAMES = { // Display names by territory id (svg path ids) → tooltip + side panel
  'ireland': 'Ireland (United Kingdom)', // name
  'united-kingdom': 'United Kingdom', // name
  'portugal': 'Portugal', // name
  'spain': 'Spain', // name
  'norway': 'Norway', // name
  'sweden': 'Sweden', // name
  'russia': 'Russian Empire', // name
  'germany': 'German Empire', // name
  'austria-hungary': 'Austria-Hungary', // name
  'france': 'France', // name
  'italy': 'Italy', // name
  'finland': 'Finland (Russian Empire)', // name
  'denmark': 'Denmark', // name
  'netherlands': 'Netherlands', // name
  'belgium': 'Belgium', // name
  'luxembourg': 'Luxembourg', // name
  'switzerland': 'Switzerland', // name
  'romania': 'Romania', // name
  'ottoman-empire': 'Ottoman Empire', // name
  'bulgaria': 'Bulgaria', // name
  'greece': 'Greece', // name
  'serbia': 'Serbia', // name
  'montenegro': 'Montenegro', // name
  'albania': 'Albania', // name
}; // end NAMES

const STATUSES = { // Bloc text by svg class (land.classList) → tooltip + panel
  'alliance': 'Triple Alliance power', // status text
  'alliance-uncommitted': 'Triple Alliance member, uncommitted', // status text
  'entente': 'Triple Entente power', // status text
  'entente-aligned': 'Balkan state backed by Russia', // status text
  'neutral': 'Neutral / unaligned state', // status text
}; // end STATUSES

const viewport = document.getElementById('viewport'); // scrolling container
const mapEl = document.getElementById('map'); // holds the inlined SVG
const tooltip = document.getElementById('tooltip'); // hover box
const playerPanel = document.getElementById('player'); // "Playing as" panel (rank drawn by game.js renderRank)
const countryPanel = document.getElementById('country-panel'); // left slide-out country panel

// The student's nation shows its live attributes (from js/game.js) instead
// of its starting ones; the other territories keep js/stats.js
let homeLandId = null; // player's home territory id
let playerStats = null; // live stats from game.js (onStats)
let refreshPanel = () => {}; // re-render open panel; set in setupSelect

function statsFor(id) { // Stats for a territory → statBars in tooltip/panel
  return id === homeLandId && playerStats ? playerStats : STATS[id]; // player's home → live stats; else STATS (stats.js)
} // end statsFor

Promise.all([ // Load map + user together
  fetch('assets/europe-1914.svg').then((res) => res.text()), // SVG text
  fetchUser(getUserId(false)).catch(() => null), // user row (fetchUser/getUserId, session.js)
]).then(([text, user]) => { // both ready
  const country = user && COUNTRIES.find((c) => c.id === user.country); // their nation (COUNTRIES, countries.js)
  if (!country) { // no nation chosen
    window.location.replace('index.html#choose'); // back to landing (index.html)
    return; // stop
  } // end if

  mapEl.innerHTML = text; // inline SVG so CSS can style paths
  const svg = mapEl.querySelector('svg'); // the <svg>
  const [, , vbW, vbH] = svg.getAttribute('viewBox').split(/\s+/).map(Number); // viewBox width/height

  const playerLands = country.territories.map((id) => svg.getElementById(id)).filter(Boolean); // player's territory <path>s
  homeLandId = country.territories[0]; // home territory id
  const home = setupPlayer(svg, country, playerLands); // border + panel; returns centre (setupPlayer)
  setupSelect(svg, playerLands); // click → panel (setupSelect)
  setupHover(svg, playerLands); // hover → tooltip (setupHover)
  // The tour starts once the game has loaded (which may reset it, see game.js)
  const loaded = startGame(getUserId(false), { // start clock/events (startGame, game.js); returns a promise
    onStats: (stats) => { // attribute updates…
      playerStats = stats; // …saved for statsFor
      refreshPanel(); // …redraw open panel
    }, // end callback
  }); // end startGame
  sizeMap(svg, vbW, vbH, home); // size + centre on home (sizeMap)
  window.addEventListener('resize', () => sizeMap(svg, vbW, vbH, null)); // keep size on resize
  const showcase = svg.getElementById(country.id === 'serbia' ? 'austria-hungary' : 'serbia'); // country shown in the tour's panel step
  const mapTour = () => startTour('map', [ // map tour steps → startTour (tour.js)
    { // step 1
      title: `You are ${country.ruler}`, // role-play intro
      text: `28 June 1914: the Archduke has just been shot in Sarajevo. You now lead <strong>${country.name}</strong> through the crisis. Choose the moves that best serve your nation.`, // intro text
    }, // end step
    { // step 2
      target: () => unionRect(playerLands), title: 'This is your nation', // highlight own lands (unionRect)
      text: 'Everything inside the gold border is yours. Watch your neighbours: crises start there.', // text
    }, // end step
    { // step 3
      target: '#country-panel', title: 'Know the other powers', // side panel
      text: 'Click any country to see its <strong>leader</strong>, <strong>government</strong>, and how <strong>stable, wealthy and ready for war</strong> it is.', // text
      before: () => selectCountry(showcase), after: () => selectCountry(null), // open panel on showcase, close after (selectCountry)
    }, // end step
    { // step 4
      target: '#clock', title: 'You control time', // clock (game.js)
      text: '<strong>▶</strong> one day<br><strong>Auto</strong> the days pass on their own<br><strong>Skip</strong> jump to your next decision<br>Time stops while a decision waits.', // text
    }, // end step
    { // step 5
      target: '#tree-button', title: 'Your record as ruler', // tree button → tree.html
      text: 'Every choice you make, and the roads not taken, is kept in your <strong>decision tree</strong>.', // text
    }, // end step
    { // step 6
      target: '#player .rank', title: 'Your strategist rank', // rank panel (renderRank, game.js)
      text: 'Your advisers score each choice against the best move on offer; your rank is the average.<br><strong>100</strong> the best move every time<br><strong>Tip</strong> build each decision on the last', // text
    }, // end step
    { // step 7
      target: '#clock .clock-skip', title: 'Your first decision awaits', // Skip button
      text: 'Press <strong>Skip</strong> to reach your first decision.', // text
    }, // end step
  ]); // end steps
  loaded.then(mapTour); // start tour after game loaded (startGame may resetTours)
  document.getElementById('tour').addEventListener('click', () => { // Tour button
    resetTours(); // forget seen parts (resetTours, tour.js)
    mapTour(); // replay
  }); // end click

  document.getElementById('locate').addEventListener('click', () => { // Locate button → recentre on home
    const scale = svg.clientWidth / vbW; // pixels per SVG unit
    viewport.scrollTo({ // smooth scroll
      left: home.x * scale - viewport.clientWidth / 2, // x
      top: home.y * scale - viewport.clientHeight / 2, // y
      behavior: 'smooth', // smooth
    }); // end options
  }); // end click
}); // end load

// The screen box around a set of territories
function unionRect(lands) { // Screen box around territories → tour step 2 target
  const boxes = lands.map((l) => l.getBoundingClientRect()); // each territory box
  const left = Math.max(0, Math.min(...boxes.map((b) => b.left))); // left, clamped to window
  const top = Math.max(0, Math.min(...boxes.map((b) => b.top))); // top
  const right = Math.min(window.innerWidth, Math.max(...boxes.map((b) => b.right))); // right
  const bottom = Math.min(window.innerHeight, Math.max(...boxes.map((b) => b.bottom))); // bottom
  return { left, top, right, bottom, width: right - left, height: bottom - top }; // box
} // end unionRect

// Open the country panel on a territory, or close it with null (the tour)
let selectCountry = () => {}; // open/close panel by code; replaced in setupSelect (used by tour)

// Scale the SVG so it covers the window at ZOOM times, centred on `center`
// (SVG coordinates), or on the current view centre when `center` is null
function sizeMap(svg, vbW, vbH, center) { // Scale SVG to ZOOM× window and centre
  const vw = viewport.clientWidth; // viewport width
  const vh = viewport.clientHeight; // viewport height
  const oldScale = svg.clientWidth / vbW || 1; // current scale
  if (!center) { // no centre given
    center = { // keep current view centre
      x: (viewport.scrollLeft + vw / 2) / oldScale, // x in SVG units
      y: (viewport.scrollTop + vh / 2) / oldScale, // y in SVG units
    }; // end centre
  } // end if

  const scale = ZOOM * Math.max(vw / vbW, vh / vbH); // cover window × ZOOM
  svg.setAttribute('width', vbW * scale); // set width
  svg.setAttribute('height', vbH * scale); // set height

  viewport.scrollLeft = center.x * scale - vw / 2; // scroll to centre x
  viewport.scrollTop = center.y * scale - vh / 2; // scroll to centre y
} // end sizeMap

// Mark the player's territories, draw their persistent border, fill in the
// "Playing as" panel, and return the centre of their combined bounds
function setupPlayer(svg, country, playerLands) { // Mark player's lands and fill "Playing as"
  playerLands.forEach((land) => land.classList.add('player')); // class for CSS
  createOutline(svg, 'player-outline').show(playerLands); // gold border (createOutline)

  const align = ALIGNMENTS[country.alignment]; // bloc (ALIGNMENTS, countries.js)
  playerPanel.querySelector('.player-name').textContent = country.name; // nation name (also read by game.js renderReport)
  playerPanel.querySelector('.player-align .swatch').style.background = align.color; // bloc colour
  playerPanel.querySelector('.player-align-text').textContent = `${align.label} · ${country.leader}`; // bloc · leader
  playerPanel.hidden = false; // show panel

  const boxes = playerLands.map((land) => land.getBBox()); // SVG boxes of lands
  const minX = Math.min(...boxes.map((b) => b.x)); // min x
  const minY = Math.min(...boxes.map((b) => b.y)); // min y
  const maxX = Math.max(...boxes.map((b) => b.x + b.width)); // max x
  const maxY = Math.max(...boxes.map((b) => b.y + b.height)); // max y
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }; // centre → sizeMap/locate
} // end setupPlayer

// An outline around a set of territories, drawn above every territory (but
// below the labels) so shared borders don't hide it. Territories can extend
// underneath neighbours that are painted later, so the outline is masked to
// the part of the territories that is actually visible. Outlines created
// later are drawn on top of earlier ones.
function createOutline(svg, id) { // Masked outline layer; returns {show, hide}
  const NS = 'http://www.w3.org/2000/svg'; // SVG namespace
  const lands = Array.from(svg.querySelectorAll('.land')); // all territory paths in paint order
  const [vbX, vbY, vbW, vbH] = svg.getAttribute('viewBox').split(/\s+/); // viewBox numbers

  const mask = document.createElementNS(NS, 'mask'); // mask element
  mask.id = `${id}-mask`; // unique id
  mask.setAttribute('maskUnits', 'userSpaceOnUse'); // mask in SVG units
  mask.setAttribute('x', vbX); // x
  mask.setAttribute('y', vbY); // y
  mask.setAttribute('width', vbW); // w
  mask.setAttribute('height', vbH); // h
  svg.querySelector('defs').appendChild(mask); // add to <defs>

  const firstLabel = svg.querySelector('.label'); // labels stay on top
  const outline = document.createElementNS(NS, 'g'); // outline group
  outline.id = id; // id
  outline.setAttribute('mask', `url(#${mask.id})`); // clip by the mask
  outline.style.display = 'none'; // hidden at first
  svg.insertBefore(outline, firstLabel); // insert below labels

  // The visible region is the selected territories minus every other
  // territory painted on top of them, so its border runs along their own
  // edges and the edges of those later territories. Stroke all of them,
  // then mask the strokes to the visible region: only the true visible
  // border survives.
  function show(selected) { // Outline the given lands
    mask.replaceChildren(); // clear mask
    outline.replaceChildren(); // clear strokes
    const first = Math.min(...selected.map((land) => lands.indexOf(land))); // first selected in paint order
    lands.slice(first).forEach((shape) => { // it and everything painted after
      const d = shape.getAttribute('d'); // path data

      const m = document.createElementNS(NS, 'path'); // mask path
      m.setAttribute('d', d); // same shape
      m.setAttribute('fill', selected.includes(shape) ? '#fff' : '#000'); // selected = visible (white), later = cover (black)
      mask.appendChild(m); // add to mask

      const o = document.createElementNS(NS, 'path'); // stroke path
      o.setAttribute('d', d); // same shape
      outline.appendChild(o); // add stroke
    }); // end loop
    outline.style.display = ''; // show
  } // end show

  function hide() { // Hide outline
    outline.style.display = 'none'; // hide
  } // end hide

  return { show, hide }; // API
} // end createOutline

// One 0-100 bar per attribute in js/stats.js (tooltip and country panel)
function statBars(stats) { // Attribute bars HTML (STAT_LABELS, stats.js)
  if (!stats) return ''; // no stats
  return Object.keys(STAT_LABELS).map((key) => `
    <div class="stat" data-stat="${key}">
      <span class="stat-label">${STAT_LABELS[key]}</span>
      <span class="stat-bar"><span style="width: ${stats[key]}%"></span></span>
      <span class="stat-value">${stats[key]}</span>
    </div>`).join(''); // join
} // end statBars

// Clicking a territory slides out the country panel on the left with its
// profile and attributes; the territory keeps an outline while it is shown.
// A click that ends a drag, the close button, Escape or a click on the sea
// closes it.
function setupSelect(svg, playerLands) { // Click territory → side panel
  const outline = createOutline(svg, 'select-outline'); // selection outline (createOutline)
  let shown = null; // territory currently in panel

  function open(land) { // Fill + open panel for a territory
    const status = Object.keys(STATUSES).find((s) => land.classList.contains(s)); // its bloc class (STATUSES)
    const profile = PROFILES[land.id] || {}; // facts (PROFILES, stats.js)
    countryPanel.querySelector('.cp-status .swatch').className = `swatch ${status || ''}`; // bloc swatch colour
    countryPanel.querySelector('.cp-status-text').textContent = STATUSES[status] || ''; // bloc text
    countryPanel.querySelector('#cp-name').textContent = NAMES[land.id] || land.id; // name (NAMES)
    countryPanel.querySelector('.cp-yours').hidden = !playerLands.includes(land); // "Your nation" tag
    countryPanel.querySelector('.cp-ideology').textContent = profile.ideology || 'Unknown'; // government
    countryPanel.querySelector('.cp-leader').textContent = profile.leader || 'Unknown'; // leader
    countryPanel.querySelector('.cp-capital').textContent = profile.capital || 'Unknown'; // capital
    countryPanel.querySelector('.cp-stats').innerHTML = statBars(statsFor(land.id)); // stat bars (statBars + statsFor)
    shown = land; // remember
    outline.show([land]); // outline it
    countryPanel.classList.add('open'); // slide out (CSS .open)
    countryPanel.inert = false; // focusable
  } // end open

  function close() { // Close panel
    shown = null; // forget
    outline.hide(); // remove outline
    countryPanel.classList.remove('open'); // slide in
    countryPanel.inert = true; // not focusable
  } // end close

  svg.addEventListener('click', (e) => { // click on map
    if (dragMoved) return; // ignore end of a drag (dragMoved)
    const land = e.target.closest('.land'); // clicked territory?
    if (land) open(land); // yes → open
    else close(); // sea → close
  }); // end click
  countryPanel.querySelector('.cp-close').addEventListener('click', close); // × button
  selectCountry = (land) => (land ? open(land) : close()); // expose for the tour (map tour step 3)
  refreshPanel = () => { // redraw when stats change (onStats)
    if (shown) open(shown); // reopen shown territory
  }; // end refreshPanel
  document.addEventListener('keydown', (e) => { // Escape key
    if (e.key === 'Escape' && countryPanel.classList.contains('open')) close(); // closes the panel
  }); // end keydown
} // end setupSelect

// Highlight the hovered territory with an outline and show its tooltip
function setupHover(svg, playerLands) { // Hover → outline + tooltip
  const outline = createOutline(svg, 'hover-outline'); // hover outline (createOutline)
  let current = null; // hovered territory

  svg.addEventListener('mouseover', (e) => { // pointer enters something
    const land = e.target.closest('.land'); // a territory?
    if (!land || land === current) return; // none or same → ignore
    if (current) current.classList.remove('hovered'); // unhighlight old
    current = land; // remember
    land.classList.add('hovered'); // CSS hover class
    outline.show([land]); // outline it

    const status = Object.keys(STATUSES).find((s) => land.classList.contains(s)); // bloc class
    const yours = playerLands.includes(land) ? ' · Your nation' : ''; // "Your nation" suffix
    tooltip.querySelector('.tt-name').textContent = NAMES[land.id] || land.id; // name
    tooltip.querySelector('.tt-status').textContent = (STATUSES[status] || '') + yours; // status
    const stats = statsFor(land.id); // stats (statsFor)
    const statsEl = tooltip.querySelector('.tt-stats'); // stats area
    statsEl.hidden = !stats; // hide if no stats
    statsEl.innerHTML = statBars(stats); // bars (statBars)
    tooltip.hidden = false; // show tooltip
  }); // end mouseover

  svg.addEventListener('mouseout', (e) => { // pointer leaves
    if (!current) return; // nothing hovered
    const next = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.land'); // where it went
    if (next === current) return; // still same territory
    current.classList.remove('hovered'); // unhighlight
    current = null; // forget
    outline.hide(); // hide outline
    tooltip.hidden = true; // hide tooltip
  }); // end mouseout

  // The map moves under a still cursor while scrolling, so drop the stale highlight
  viewport.addEventListener('scroll', () => { // scrolling
    if (!current) return; // nothing hovered
    current.classList.remove('hovered'); // unhighlight
    current = null; // forget
    outline.hide(); // hide outline
    tooltip.hidden = true; // hide tooltip
  }); // end scroll

  svg.addEventListener('mousemove', (e) => { // move tooltip with cursor
    if (tooltip.hidden) return; // hidden → skip
    const pad = 16; // offset
    const rect = tooltip.getBoundingClientRect(); // tooltip size
    let x = e.clientX + pad; // right of cursor
    let y = e.clientY + pad; // below cursor
    if (x + rect.width > window.innerWidth) x = e.clientX - rect.width - pad; // flip left at edge
    if (y + rect.height > window.innerHeight) y = e.clientY - rect.height - pad; // flip up at edge
    tooltip.style.left = x + 'px'; // set x
    tooltip.style.top = y + 'px'; // set y
  }); // end mousemove
} // end setupHover

// Click-and-drag panning, in addition to normal scrolling. `dragMoved`
// tells the click that ends a drag apart from a real click on a territory.
let drag = null; // drag start state
let dragMoved = false; // did this drag move? (read by setupSelect click)

viewport.addEventListener('mousedown', (e) => { // mouse down starts drag
  if (e.button !== 0) return; // left button only
  drag = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop }; // start point + scroll
  dragMoved = false; // not moved yet
  viewport.classList.add('dragging'); // grab cursor
}); // end mousedown

window.addEventListener('mousemove', (e) => { // dragging
  if (!drag) return; // not dragging
  if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) dragMoved = true; // >4px → real drag
  viewport.scrollLeft = drag.left - (e.clientX - drag.x); // pan x
  viewport.scrollTop = drag.top - (e.clientY - drag.y); // pan y
}); // end mousemove

window.addEventListener('mouseup', () => { // release
  drag = null; // end drag
  viewport.classList.remove('dragging'); // normal cursor
}); // end mouseup
