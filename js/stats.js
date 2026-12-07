/*
  stats.js

  Each map territory's attributes, shown in the hover tooltip and the
  country panel on the map, plus a short profile (PROFILES) for the panel.
  Keys are territory ids in assets/europe-1914.svg (the same ids as NAMES in
  js/map.js). The three attributes are the ones the AI simulation tracks
  (ai/prompts/system.md, section 6), each on a 0-100 scale:

    stability  - government legitimacy, internal tensions, ability to keep order
    economy    - Economic Strength: industry, trade, finances, infrastructure
    warSupport - willingness of the population and elites to back military confrontation

  These are simulation estimates for June 1914, not historical
  measurements. A player's own nation starts from the values of its home
  territory (the first in its `territories`, js/countries.js) and then
  moves with the changes of the options it chooses.
*/

const STAT_LABELS = { // Display names of the 3 attributes → map.js tooltip/panel, game.js chips, tree.js detail, ai/generate.js prompts
  stability: 'Stability', // stability label
  economy: 'Economic Strength', // economy label
  warSupport: 'War Support', // warSupport label
}; // end STAT_LABELS

const STATS = { // Starting attributes per territory (0-100) → map.js statsFor, server.js startingStats
  'germany': { stability: 72, economy: 85, warSupport: 55 }, // Germany
  'austria-hungary': { stability: 70, economy: 60, warSupport: 50 }, // Austria-Hungary (home of the A-H player)
  'russia': { stability: 55, economy: 55, warSupport: 50 }, // Russia
  'france': { stability: 68, economy: 72, warSupport: 45 }, // France
  'united-kingdom': { stability: 62, economy: 88, warSupport: 35 }, // UK
  'ireland': { stability: 40, economy: 45, warSupport: 30 }, // Ireland
  'italy': { stability: 58, economy: 50, warSupport: 35 }, // Italy
  'serbia': { stability: 65, economy: 30, warSupport: 75 }, // Serbia
  'montenegro': { stability: 60, economy: 15, warSupport: 65 }, // Montenegro
  'finland': { stability: 50, economy: 35, warSupport: 15 }, // Finland
  'ottoman-empire': { stability: 45, economy: 30, warSupport: 55 }, // Ottoman Empire
  'spain': { stability: 50, economy: 40, warSupport: 20 }, // Spain
  'portugal': { stability: 40, economy: 30, warSupport: 25 }, // Portugal
  'norway': { stability: 80, economy: 45, warSupport: 15 }, // Norway
  'sweden': { stability: 78, economy: 55, warSupport: 20 }, // Sweden
  'denmark': { stability: 80, economy: 55, warSupport: 10 }, // Denmark
  'netherlands': { stability: 82, economy: 65, warSupport: 15 }, // Netherlands
  'belgium': { stability: 75, economy: 70, warSupport: 30 }, // Belgium
  'luxembourg': { stability: 80, economy: 50, warSupport: 5 }, // Luxembourg
  'switzerland': { stability: 88, economy: 65, warSupport: 15 }, // Switzerland
  'romania': { stability: 60, economy: 40, warSupport: 40 }, // Romania
  'bulgaria': { stability: 55, economy: 30, warSupport: 60 }, // Bulgaria
  'greece': { stability: 62, economy: 35, warSupport: 55 }, // Greece
  'albania': { stability: 20, economy: 10, warSupport: 40 }, // Albania
}; // end STATS

// Basic facts for the country panel on the map (June 1914)
const PROFILES = { // Facts per territory → map.js side panel
  'germany': { ideology: 'Federal constitutional monarchy', leader: 'Kaiser Wilhelm II', capital: 'Berlin' }, // Germany
  'austria-hungary': { ideology: 'Dual monarchy', leader: 'Emperor Franz Joseph I', capital: 'Vienna and Budapest' }, // Austria-Hungary
  'russia': { ideology: 'Autocracy with a limited Duma', leader: 'Tsar Nicholas II', capital: 'St Petersburg' }, // Russia
  'france': { ideology: 'Parliamentary republic (Third Republic)', leader: 'President Raymond Poincaré', capital: 'Paris' }, // France
  'united-kingdom': { ideology: 'Constitutional monarchy', leader: 'Prime Minister H. H. Asquith', capital: 'London' }, // UK
  'ireland': { ideology: 'Part of the United Kingdom (Home Rule dispute)', leader: 'Governed from London', capital: 'Dublin' }, // Ireland
  'italy': { ideology: 'Constitutional monarchy', leader: 'Prime Minister Antonio Salandra', capital: 'Rome' }, // Italy
  'serbia': { ideology: 'Constitutional monarchy', leader: 'Prime Minister Nikola Pašić', capital: 'Belgrade' }, // Serbia
  'montenegro': { ideology: 'Constitutional monarchy', leader: 'King Nicholas I', capital: 'Cetinje' }, // Montenegro
  'finland': { ideology: 'Grand Duchy within the Russian Empire', leader: 'Tsar Nicholas II (as Grand Duke)', capital: 'Helsinki' }, // Finland
  'ottoman-empire': { ideology: 'Constitutional sultanate under the Young Turks', leader: 'Sultan Mehmed V', capital: 'Constantinople' }, // Ottoman Empire
  'spain': { ideology: 'Constitutional monarchy', leader: 'King Alfonso XIII', capital: 'Madrid' }, // Spain
  'portugal': { ideology: 'Parliamentary republic', leader: 'President Manuel de Arriaga', capital: 'Lisbon' }, // Portugal
  'norway': { ideology: 'Constitutional monarchy', leader: 'King Haakon VII', capital: 'Kristiania' }, // Norway
  'sweden': { ideology: 'Constitutional monarchy', leader: 'King Gustaf V', capital: 'Stockholm' }, // Sweden
  'denmark': { ideology: 'Constitutional monarchy', leader: 'King Christian X', capital: 'Copenhagen' }, // Denmark
  'netherlands': { ideology: 'Constitutional monarchy', leader: 'Queen Wilhelmina', capital: 'Amsterdam' }, // Netherlands
  'belgium': { ideology: 'Constitutional monarchy (neutrality guaranteed by treaty)', leader: 'King Albert I', capital: 'Brussels' }, // Belgium
  'luxembourg': { ideology: 'Grand duchy (neutrality guaranteed by treaty)', leader: 'Grand Duchess Marie-Adélaïde', capital: 'Luxembourg' }, // Luxembourg
  'switzerland': { ideology: 'Federal republic', leader: 'Federal Council', capital: 'Bern' }, // Switzerland
  'romania': { ideology: 'Constitutional monarchy', leader: 'King Carol I', capital: 'Bucharest' }, // Romania
  'bulgaria': { ideology: 'Constitutional monarchy', leader: 'Tsar Ferdinand I', capital: 'Sofia' }, // Bulgaria
  'greece': { ideology: 'Constitutional monarchy', leader: 'Prime Minister Eleftherios Venizelos', capital: 'Athens' }, // Greece
  'albania': { ideology: 'Principality under great-power supervision', leader: 'Prince Wilhelm of Wied', capital: 'Durrës' }, // Albania
}; // end PROFILES

// Keep an attribute value inside the 0-100 scale
function clampStat(value) { // Clamp 0-100 (exported; currentStats in decisions.js clamps inline)
  return Math.max(0, Math.min(100, Math.round(value))); // round, then clamp
} // end clampStat

if (typeof module !== 'undefined') { // Node only
  module.exports = { STAT_LABELS, STATS, PROFILES, clampStat }; // export for server.js
}
