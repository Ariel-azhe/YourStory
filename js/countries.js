/*
  countries.js

  The nations a student can role-play, shared by the landing page (cards),
  the map (which territories to highlight and centre on) and the server
  (to validate a selection and describe the nation to the AI). Loaded as a
  plain <script> in the browser, where it defines the COUNTRIES, ALIGNMENTS
  and DIFFICULTIES globals, and require()d by server.js.

  `territories` are territory ids in assets/europe-1914.svg that the nation
  controls in June 1914; the first is its home territory, whose starting
  attributes (js/stats.js) are the nation's. The map centres on their
  combined bounds. `ruler` is the principal decision-maker the student
  plays; `difficulty` runs from 1 (approachable) to 4 (very hard).
*/

const ALIGNMENTS = { // Alliance bloc labels/colours → used by map.js (side panel) and landing.js (cards)
  alliance: { label: 'Triple Alliance', color: '#c8553d' }, // Triple Alliance: red
  entente: { label: 'Triple Entente', color: '#86aacb' }, // Triple Entente: blue
  'entente-aligned': { label: 'Backed by Russia', color: '#6fb39b' }, // Serbia's bloc: green
}; // end ALIGNMENTS

const DIFFICULTIES = ['Approachable', 'Moderate', 'Hard', 'Very hard']; // Difficulty names, index = difficulty-1 → landing.js shows on cards

const COUNTRIES = [ // Playable nations → landing.js cards, map.js highlight, server.js validation and AI prompts (ai/generate.js)
  { // one nation
    id: 'austria-hungary', // id saved in users.country (server.js PUT /country)
    name: 'Austria-Hungary', // display name
    alignment: 'alliance', // bloc key into ALIGNMENTS
    difficulty: 4, // 1-4, label via DIFFICULTIES
    ruler: 'Emperor Franz Joseph I', // title the student plays → map.js tour "You are …", AI prompts {{ruler}}
    leader: 'Franz Joseph I', // short leader name
    summary: 'A multinational empire whose heir has just been shot in Sarajevo. Punishing Serbia could hold it together, or drag it into war with Russia.', // landing card blurb
    territories: ['austria-hungary'], // territory ids in assets/europe-1914.svg; first = home, its STATS (stats.js) are the start stats (startingStats, server.js)
  }, // end nation
  { // one nation
    id: 'germany', // id
    name: 'German Empire', // display name
    alignment: 'alliance', // bloc
    difficulty: 2, // difficulty
    ruler: 'Kaiser Wilhelm II', // ruler
    leader: 'Wilhelm II', // leader
    summary: 'Europe\'s industrial powerhouse, bound to Austria-Hungary and fearful of encirclement by France and Russia.', // blurb
    territories: ['germany'], // territories
  }, // end nation
  { // one nation
    id: 'russia', // id
    name: 'Russian Empire', // display name
    alignment: 'entente', // bloc
    difficulty: 3, // difficulty
    ruler: 'Tsar Nicholas II', // ruler
    leader: 'Nicholas II', // leader
    summary: 'A vast autocracy industrialising fast, protector of Serbia and haunted by the revolution of 1905.', // blurb
    territories: ['russia', 'finland'], // territories (Finland included)
  }, // end nation
  { // one nation
    id: 'france', // id
    name: 'France', // display name
    alignment: 'entente', // bloc
    difficulty: 2, // difficulty
    ruler: 'President Raymond Poincaré', // ruler
    leader: 'Raymond Poincaré', // leader
    summary: 'A republic allied to Russia, still mourning Alsace-Lorraine, lost to Germany in 1871.', // blurb
    territories: ['france'], // territories
  }, // end nation
  { // one nation
    id: 'united-kingdom', // id
    name: 'United Kingdom', // display name
    alignment: 'entente', // bloc
    difficulty: 2, // difficulty
    ruler: 'Prime Minister H. H. Asquith', // ruler
    leader: 'H. H. Asquith', // leader
    summary: 'The world\'s largest empire, loosely tied to the Entente and close to civil war over Irish Home Rule.', // blurb
    territories: ['united-kingdom', 'ireland'], // territories (Ireland included)
  }, // end nation
  { // one nation
    id: 'serbia', // id
    name: 'Serbia', // display name
    alignment: 'entente-aligned', // bloc
    difficulty: 3, // difficulty
    ruler: 'Prime Minister Nikola Pašić', // ruler
    leader: 'Nikola Pašić', // leader
    summary: 'A small kingdom fresh from victory in the Balkan Wars, accused by Vienna of arming the assassins.', // blurb
    territories: ['serbia'], // territories
  }, // end nation
]; // end COUNTRIES

if (typeof module !== 'undefined') { // Node only (browser has no `module`)
  module.exports = { COUNTRIES, ALIGNMENTS, DIFFICULTIES }; // export for server.js / ai/*.js require()
}
