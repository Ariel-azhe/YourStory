/*
  landing.js

  Builds the nation carousel from COUNTRIES: the selected nation sits
  enlarged in the middle with its neighbours on either side (wrapping
  round), and the arrows, a click on a side card, the arrow keys or a swipe
  move it. Austria-Hungary is selected by default, or the nation this
  browser chose before. On submit the choice is recorded through
  PUT /api/users/:id/country before opening the map; a name other than the
  saved one starts a new save of its own, from the beginning.
*/

const form = document.getElementById('select-form'); // <form> on index.html
const stage = document.getElementById('nation-list'); // carousel track holding the cards
const dots = document.querySelector('.carousel-dots'); // position dots under the carousel
const nameInput = document.getElementById('student-name'); // name box
const submit = document.getElementById('submit'); // "Play as X" button
const statusEl = document.getElementById('form-status'); // error/status line

let index = Math.max(0, COUNTRIES.findIndex((c) => c.id === 'austria-hungary')); // selected card index; default Austria-Hungary (COUNTRIES, countries.js)

function renderCards() { // Build one card per nation
  stage.innerHTML = COUNTRIES.map((c, i) => { // card HTML from COUNTRIES (countries.js); returned template = card markup
    const align = ALIGNMENTS[c.alignment]; // bloc colour/label (ALIGNMENTS, countries.js)
    const pips = DIFFICULTIES.map((_, p) => // difficulty pips (DIFFICULTIES, countries.js)
      `<span class="pip${p < c.difficulty ? ' on' : ''}"></span>`).join(''); // filled pip if below difficulty
    return `
      <article class="nation" data-index="${i}" style="--align: ${align.color}">
        <h3>${c.name}</h3>
        <div class="nation-meta">
          <span><span class="align-chip"></span>${align.label}</span>
          <span><span class="pips" aria-hidden="true">${pips}</span>${DIFFICULTIES[c.difficulty - 1]}</span>
        </div>
        <p class="summary">${c.summary}</p>
        <p class="leader">Led by ${c.leader}</p>
      </article>`;
  }).join(''); // join cards into the track
  dots.innerHTML = COUNTRIES.map(() => '<span></span>').join(''); // one dot per nation
} // end renderCards

// Place every card by its distance from the selected one, the shorter way round
function layout() { // Position cards around the selected one (CSS uses --offset)
  const n = COUNTRIES.length; // number of cards
  stage.querySelectorAll('.nation').forEach((card) => { // for each card
    let offset = (Number(card.dataset.index) - index + n) % n; // distance from selection, wrapped
    if (offset > n / 2) offset -= n; // go the shorter way round
    card.style.setProperty('--offset', offset); // CSS var → transform in style.css
    card.classList.toggle('current', offset === 0); // middle card enlarged
    card.classList.toggle('far', Math.abs(offset) > 1); // hide cards more than one away
    card.setAttribute('aria-hidden', String(offset !== 0)); // only the middle is read by screen readers
  }); // end card loop
  dots.querySelectorAll('span').forEach((d, i) => d.classList.toggle('on', i === index)); // highlight current dot
  const country = COUNTRIES[index]; // selected nation
  submit.textContent = `Play as ${country.name}`; // button label
  stage.setAttribute('aria-label', `${country.name}, ${index + 1} of ${n}`); // accessible label
} // end layout

function select(i) { // Select card i (wraps)
  index = (i + COUNTRIES.length) % COUNTRIES.length; // wrap index
  statusEl.textContent = ''; // clear errors
  layout(); // redraw (layout)
} // end select

document.querySelector('.carousel-arrow.prev').addEventListener('click', () => select(index - 1)); // left arrow → previous
document.querySelector('.carousel-arrow.next').addEventListener('click', () => select(index + 1)); // right arrow → next
stage.addEventListener('click', (e) => { // click a side card
  const card = e.target.closest('.nation'); // clicked card
  if (card && !card.classList.contains('current')) select(Number(card.dataset.index)); // select it unless already current
}); // end click
stage.addEventListener('keydown', (e) => { // keyboard
  if (e.key === 'ArrowLeft') select(index - 1); // ← previous
  else if (e.key === 'ArrowRight') select(index + 1); // → next
  else return; // other keys ignored
  e.preventDefault(); // stop page scroll
}); // end keydown
let touchX = null; // swipe start x
stage.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true }); // remember touch start
stage.addEventListener('touchend', (e) => { // swipe end
  const dx = e.changedTouches[0].clientX - touchX; // horizontal distance
  if (Math.abs(dx) > 40) select(index + (dx < 0 ? 1 : -1)); // >40px → move one card
}); // end touchend

form.addEventListener('submit', async (e) => { // Submit: save name + nation
  e.preventDefault(); // no page reload
  const country = COUNTRIES[index]; // chosen nation
  const name = nameInput.value.trim(); // typed name
  if (!name) { // name required
    statusEl.textContent = 'Enter your name so your teacher knows which nation you chose.'; // ask for name
    nameInput.focus(); // focus box
    return; // stop
  } // end check

  submit.disabled = true; // block double submit
  statusEl.textContent = 'Saving your selection…'; // status
  try { // request
    const saved = await fetchUser(getUserId(false)); // this browser's current save, if any (session.js)
    const sameName = saved && saved.name.trim().toLowerCase() === name.toLowerCase(); // same student?
    const id = sameName ? saved.id : newUserId(); // a new name starts a new save from 28 June (newUserId, session.js)
    const res = await fetch(`/api/users/${id}/country`, { // PUT /country → server.js handleApi (creates user row)
      method: 'PUT', // update
      headers: { 'Content-Type': 'application/json' }, // JSON
      body: JSON.stringify({ name, country: country.id }), // name + nation id
    }); // end options
    if (!res.ok) throw new Error((await res.json()).error || res.statusText); // server error message
    window.location.href = 'map.html'; // go to the map (map.js)
  } catch (err) { // failed
    statusEl.textContent = `Could not save your selection (${err.message}). Please try again.`; // show error
    submit.disabled = false; // allow retry
  } // end try
}); // end submit

renderCards(); // draw cards
layout(); // position them

// A returning student sees their earlier choice already selected
fetchUser(getUserId(false)).then((user) => { // Returning student: preselect saved nation (fetchUser, getUserId in session.js)
  if (!user) return; // no saved user
  if (!nameInput.value) nameInput.value = user.name; // prefill name
  const i = COUNTRIES.findIndex((c) => c.id === user.country); // their nation's index
  if (i >= 0) { // found
    select(i); // select it
    statusEl.textContent = `Currently playing as ${COUNTRIES[i].name}.`; // tell them
  } // end if
}).catch(() => {}); // ignore network errors
