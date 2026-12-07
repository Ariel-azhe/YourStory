/*
  tour.js

  A guided tour shown once per player: a card with an OK button next to one
  part of the screen at a time, with the rest of the page dimmed and not
  clickable. The tour comes in parts that start the first time the student
  reaches them (the map, a decision, the justification, an outcome, the
  tree), so each part explains what is on screen at that moment.

    startTour(name, steps)  shows a part unless it was seen before; parts
                            started while another is showing wait their turn.
                            "Skip tour" skips every part still to come.
    resetTours()            forgets which parts were seen (the Tour button)

  A step is { target, title, text, before, after }: `target` is an element,
  a selector, a list of elements, or a function returning one of those (or
  a DOMRect-like box); no target centres the card. `before` and `after` run around the step.
*/

const TOUR_KEY = 'yourstory.tours'; // localStorage key: list of finished tour parts
// Every part, so "Skip tour" can skip the ones still to come
const TOUR_PARTS = ['map', 'decision', /* JUSTIFICATION DISABLED: 'justify', */ 'outcome', 'tree']; // all part names → Skip marks them all seen; parts started by map.js (map), game.js (decision/justify/outcome), tree.js (tree)

function toursSeen() { // Read finished parts from localStorage
  try { // storage may be blocked
    return JSON.parse(localStorage.getItem(TOUR_KEY)) || []; // parse saved list
  } catch { // bad/blocked storage
    return []; // treat as none seen
  } // end try
} // end toursSeen

function markTourSeen(name) { // Add a part to the seen list
  try { // try storage
    localStorage.setItem(TOUR_KEY, JSON.stringify([...new Set([...toursSeen(), name])])); // save list without duplicates (toursSeen)
  } catch { // blocked storage
    // Without storage the tour may show again next time
  } // end try
} // end markTourSeen

function resetTours() { // Forget all parts → called by game.js startGame (fresh save) and map.js Tour button
  try { // try storage
    localStorage.removeItem(TOUR_KEY); // delete key
  } catch { // blocked storage
    // Nothing stored
  } // end try
} // end resetTours

const tourQueue = []; // parts waiting to show
let tourRunning = false; // is a part on screen now?

function startTour(name, steps) { // Queue a part unless seen/queued → called from map.js, game.js, tree.js
  if (toursSeen().includes(name) || tourQueue.some((t) => t.name === name)) return; // already seen (toursSeen) or queued → skip
  tourQueue.push({ name, steps }); // queue it
  if (!tourRunning) nextTour(); // nothing showing → start (nextTour)
} // end startTour

function nextTour() { // Show the next queued part
  const part = tourQueue.shift(); // take first
  if (!part) { // queue empty
    tourRunning = false; // nothing running
    return; // stop
  } // end if
  tourRunning = true; // mark running
  // Seen only once finished (OK to the end, or Skip), so leaving the page
  // part-way through shows it again next time
  runTour(part.steps.filter(Boolean), () => { // run it (falsy steps dropped); when done…
    markTourSeen(part.name); // …mark seen (markTourSeen)
    nextTour(); // …then next part
  }); // end callback
} // end nextTour

function runTour(steps, done) { // Show one part's steps; call done() at the end
  const overlay = document.createElement('div'); // full-screen dimmer (styles: .tour in style.css)
  overlay.className = 'tour'; // class
  overlay.innerHTML = `
    <div class="tour-hole"></div>
    <div class="tour-card panel" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <p class="tour-count"></p>
      <h3 id="tour-title"></h3>
      <p class="tour-text"></p>
      <div class="tour-foot">
        <button type="button" class="tour-skip">Skip tour</button>
        <button type="button" class="tour-ok">OK</button>
      </div>
    </div>`;
  document.body.appendChild(overlay); // add to page
  const hole = overlay.querySelector('.tour-hole'); // bright cut-out over the target
  const card = overlay.querySelector('.tour-card'); // the card
  let index = -1; // current step index
  let box = null; // target's screen box

  function resolve(target, scroll = true) { // Turn a target into a screen box
    let t = typeof target === 'function' ? target() : target; // function → call it
    if (typeof t === 'string') t = document.querySelector(t); // selector → element
    // An element without a box of its own (display: contents): its children
    if (t instanceof Element && getComputedStyle(t).display === 'contents') t = Array.from(t.children); // display:contents → use its children
    if (Array.isArray(t)) { // several elements
      const boxes = t.filter((el) => el.getClientRects().length); // only visible ones
      if (!boxes.length) return null; // none visible
      if (scroll) boxes[boxes.length - 1].scrollIntoView({ block: 'nearest', inline: 'nearest' }); // bring into view
      const rects = boxes.map((el) => el.getBoundingClientRect()); // their boxes
      const left = Math.min(...rects.map((r) => r.left)); // union left
      const top = Math.min(...rects.map((r) => r.top)); // union top
      const right = Math.max(...rects.map((r) => r.right)); // union right
      const bottom = Math.max(...rects.map((r) => r.bottom)); // union bottom
      return { left, top, right, bottom, width: right - left, height: bottom - top }; // union box
    } // end list
    if (t instanceof Element) { // single element
      if (!t.getClientRects().length) return null; // hidden
      if (scroll) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // bring into view
      return t.getBoundingClientRect(); // its box
    } // end element
    return t || null; // plain box object, or null (centred)
  } // end resolve

  // Put the hole over the target and the card beside it, inside the window
  function place() { // Position hole and card
    const pad = 8; // space around target
    const vw = window.innerWidth; // window width
    const vh = window.innerHeight; // window height
    if (box) { // has target
      Object.assign(hole.style, { // hole = target box + pad
        left: `${box.left - pad}px`, top: `${box.top - pad}px`, // left/top
        width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px`, // width/height
      }); // end assign
    } else { // no target
      Object.assign(hole.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: '0px', height: '0px' }); // hole collapsed to centre
    } // end hole
    const cw = card.offsetWidth; // card width
    const ch = card.offsetHeight; // card height
    let x; // card x
    let y; // card y
    if (!box) { // no target → centre
      x = (vw - cw) / 2; // centre x
      y = (vh - ch) / 2; // centre y
    } else if (box.bottom + pad + 12 + ch < vh) { // room below
      x = box.left + box.width / 2 - cw / 2; // centred under
      y = box.bottom + pad + 12; // below
    } else if (box.top - pad - 12 - ch > 0) { // room above
      x = box.left + box.width / 2 - cw / 2; // centred over
      y = box.top - pad - 12 - ch; // above
    } else if (box.left - pad - 12 - cw > 0) { // room left
      x = box.left - pad - 12 - cw; // left side
      y = box.top + box.height / 2 - ch / 2; // vertically centred
    } else { // else right side
      x = box.right + pad + 12; // right side
      y = box.top + box.height / 2 - ch / 2; // vertically centred
    } // end placement
    card.style.left = `${Math.max(12, Math.min(vw - cw - 12, x))}px`; // clamp inside window
    card.style.top = `${Math.max(12, Math.min(vh - ch - 12, y))}px`; // clamp inside window
  } // end place

  function show(i) { // Go to step i
    if (index >= 0 && steps[index].after) steps[index].after(); // run previous step's after()
    index = i; // set index
    if (index >= steps.length) return finish(); // past the end → finish
    const step = steps[index]; // this step
    if (step.before) { // has a before() (e.g. open a panel)
      // Let whatever it opened slide into place before measuring it
      step.before(); // run it
      card.style.visibility = 'hidden'; // hide card meanwhile
      setTimeout(() => { // wait for animations
        card.style.visibility = ''; // show card
        if (index === i) fill(step); // still this step → fill
      }, 400); // 400ms
      return; // done for now
    } // end before
    fill(step); // no before → fill now
  } // end show

  function fill(step) { // Fill card text and place it
    box = resolve(step.target); // measure target (resolve)
    card.querySelector('.tour-count').textContent = steps.length > 1 ? `${index + 1} of ${steps.length}` : ''; // "2 of 5"
    card.querySelector('#tour-title').textContent = step.title; // title
    card.querySelector('.tour-text').innerHTML = step.text; // text (HTML allowed; written in code, not user input)
    card.querySelector('.tour-ok').textContent = index === steps.length - 1 ? 'Got it' : 'OK'; // last step says "Got it"
    card.querySelector('.tour-skip').hidden = index === steps.length - 1; // no Skip on the last step
    place(); // position (place)
    card.querySelector('.tour-ok').focus(); // keyboard focus on OK
  } // end fill

  function finish() { // Close the tour
    window.removeEventListener('resize', onResize); // stop resize tracking
    window.removeEventListener('scroll', onScroll, true); // stop scroll tracking
    overlay.remove(); // remove overlay
    done(); // callback (nextTour marks seen)
  } // end finish

  function onResize() { // Re-measure on resize
    box = resolve(steps[index].target); // measure
    place(); // place
  } // end onResize

  // Follow the target while anything scrolls (e.g. the decision window
  // scrolling to a text box that just got focus)
  function onScroll() { // Re-measure on scroll (no scrolling of its own)
    if (index >= steps.length || !steps[index]) return; // tour over
    box = resolve(steps[index].target, false); // measure without scrolling
    place(); // place
  } // end onScroll

  card.querySelector('.tour-ok').addEventListener('click', () => show(index + 1)); // OK → next step (show)
  card.querySelector('.tour-skip').addEventListener('click', () => { // Skip tour
    if (steps[index].after) steps[index].after(); // run current after()
    TOUR_PARTS.forEach(markTourSeen); // mark every part seen
    tourQueue.length = 0; // clear queue
    index = steps.length; // past the end
    finish(); // close
  }); // end skip
  window.addEventListener('resize', onResize); // track resize
  window.addEventListener('scroll', onScroll, true); // track any scroll (capture)
  show(0); // start at step 0
} // end runTour
