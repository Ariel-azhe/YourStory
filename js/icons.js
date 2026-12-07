/*
  icons.js

  Line-art glyphs (32×32, drawn with currentColor) used inside the square
  icon tiles on the decision tree and the map's event window, plus
  the tree icon on the map's toolbar button. OPTION_ICONS lists the ones
  the AI may pick for decisions and options (ai/schema.js).
*/

const ICONS = { // SVG inner shapes by name → used by iconSvg below
  star: '<polygon points="16,4 19,12.5 28,12.5 21,18 23.5,27 16,21.5 8.5,27 11,18 4,12.5 13,12.5" />', // star (tree root)
  swords: // crossed swords
    '<path d="M6 6 22 22M19 25l6-6M22 22l5 5" />' + // blade 1
    '<path d="M26 6 10 22M7 19l6 6M10 22l-5 5" />', // blade 2
  scroll: // scroll
    '<rect x="8" y="5" width="16" height="22" rx="1" />' + // paper
    '<path d="M12 11h8M12 15h8M12 19h5" />', // text lines
  gear: // gear
    '<circle cx="16" cy="16" r="8" /><circle cx="16" cy="16" r="3" />' + // rings
    '<path stroke-width="3" d="M16 3v4M16 25v4M3 16h4M25 16h4M6.8 6.8l2.8 2.8M22.4 22.4l2.8 2.8M25.2 6.8l-2.8 2.8M9.6 22.4l-2.8 2.8" />', // teeth
  crown: '<path d="M5 24 4 10l7 6 5-9 5 9 7-6-1 14Z" /><path d="M6 28h20" />', // crown
  shield: '<path d="M16 4 26 8v7c0 6.5-4.2 11-10 13C10.2 26 6 21.5 6 15V8Z" /><path d="M16 9v14" />', // shield
  coin: '<circle cx="16" cy="16" r="11" /><path d="M19.5 11.5c-1-1-2.2-1.5-3.5-1.5-2.2 0-3.5 1.2-3.5 2.8 0 3.9 7.5 2.2 7.5 6.2 0 1.7-1.6 3-4 3-1.5 0-3-.6-4-1.6M16 7.5v2.5M16 22v2.5" />', // coin
  people: // people
    '<circle cx="11" cy="11" r="4" /><circle cx="22" cy="12" r="3.2" />' + // heads
    '<path d="M3.5 26c.7-4.8 3.6-7.5 7.5-7.5s6.8 2.7 7.5 7.5M18.5 19.5c1-.7 2.2-1 3.5-1 3.3 0 5.5 2.4 6 6.5" />', // bodies
  ship: '<path d="M4 21h24l-3.5 6h-17Z" /><path d="M16 4v17M16 6l8 11h-8M14 9l-6 8h6" />', // ship
  flag: '<path d="M8 28V4" /><path d="M8 5h15l-3.5 5.5L23 16H8" />', // flag (also finished-game placeholder, tree.js)
  handshake: '<path d="M3 13l5-4 5 2 3-2 4 1 5-1 4 4" /><path d="M8 9l-1 9 6 6c1 1 2.6 1 3.5 0l7-7M13 11l-3 4c-.6 1 .4 2.4 1.6 1.8L16 14l5 5" />', // handshake
  alert: '<path d="M16 6v12" stroke-width="3.5" /><circle cx="16" cy="25" r="2" fill="currentColor" />', // alert (!)
  question: '<path d="M11 11a5 5 0 1 1 7 4.6c-1.3.6-2 1.5-2 2.9V20" /><circle cx="16" cy="25" r="1.2" fill="currentColor" />', // question (fallback for unknown names)
  tree: // tree (map toolbar button)
    '<rect x="12" y="3" width="8" height="6" /><rect x="3" y="23" width="8" height="6" /><rect x="21" y="23" width="8" height="6" />' + // boxes
    '<path d="M16 9v7M7 23v-7h18v7" />', // connectors
}; // end ICONS

const OPTION_ICONS = ['swords', 'scroll', 'gear', 'crown', 'shield', 'coin', 'people', 'ship', 'flag', 'handshake', 'star']; // Icon names the AI may choose → ai/schema.js enum in RESPONSE_SCHEMA + normalise check

function iconSvg(name) { // Build an <svg> string for an icon → called by game.js (event window) and tree.js (medallions)
  return `<svg class="glyph" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" ` + // svg wrapper, stroke style
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.question}</svg>`; // insert shapes; unknown name → question
} // end iconSvg

if (typeof module !== 'undefined') { // Node only
  module.exports = { OPTION_ICONS }; // export for ai/schema.js
}
