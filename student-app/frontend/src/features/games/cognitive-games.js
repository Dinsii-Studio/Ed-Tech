/**
 * The approved standalone cognitive games hosted by the shared game page
 * (cognitive-game-page.js). One entry per game; the route, header setting and
 * page all come from this list. Data only: no page imports.
 *
 * Each game lives unchanged in ./cognitive/<id>/ (byte-for-byte copies of the
 * QA-accepted builds, checked by SHA-256 in tests/cognitive-games.test.mjs).
 * The catalogue cards that open each game are in cognitive-data.js.
 *
 * - `background`: the game's own background, shown while it loads.
 * - `light`: the loading text needs dark ink on that background.
 * - `exit`: the game has its own Back control that would try to leave the
 *   frame (see cognitive-game-exit.js).
 * - `sandbox`: one extra frame permission the game needs: `allow-forms` for a
 *   settings form, `allow-modals` for the game's own alert(). Never
 *   `allow-same-origin` (see cognitive-game-page.js).
 * - `sizedStart`: the game's script must wait until the frame has a size (see
 *   cognitive-game-start.js). Not combined with `exit`.
 * - `heldEscape`: the game opens and closes its pause window over and over
 *   while Escape is held (see cognitive-game-escape.js). Not combined with
 *   `exit`; `sizedStart` already includes it.
 * - `portraitHeight`: the least height, in px, at which the game uses its
 *   portrait layout. Smaller portrait frames are scaled to it.
 * - `landscapeWidth`, `landscapeHeight`: the least size, in px, at which the
 *   game's landscape layout fits. Smaller landscape frames are scaled to it.
 *
 * Schulte Table was integrated first and keeps its own page
 * (schulte-table-page.js).
 */
const game = (id, name, icon, background, options = {}) => Object.freeze({
  id,
  name,
  icon,
  background,
  light: false,
  exit: null,
  sandbox: null,
  sizedStart: false,
  heldEscape: false,
  portraitHeight: 0,
  landscapeWidth: 0,
  landscapeHeight: 0,
  ...options,
  path: `/student/cognitive/${id}`,
  route: `#/student/cognitive/${id}`,
  url: new URL(`./cognitive/${id}/index.html`, import.meta.url).href,
});

export const COGNITIVE_GAMES = Object.freeze([
  // Puzzles and boards
  game('nonogram', 'Nonogram', '🖍️', '#6551ad'),
  game('sudoku', 'Sudoku', '✏️', '#090f29'),
  game('2048', '2048', '🟧', '#100e31'),
  game('tic-tac-toe', 'Tic Tac Toe', '⭕', '#151039'),
  game('chess', 'Chess', '♟️', '#101127'),
  game('tower-of-hanoi', 'Tower of Hanoi', '🗼', '#121339'),
  game('sliding-puzzle', 'Sliding Puzzle', '🖼️', '#090d23', { sandbox: 'allow-modals' }),
  // These three fit a 320 px high phone on their own, but not below the app's bar.
  game('zigsa-puzzle', 'Zigsa Puzzle', '🧩', '#100d29', { landscapeHeight: 320 }),
  game('cube-rush', 'Cube Rush', '🧊', '#09091c', { heldEscape: true, landscapeHeight: 300 }),
  game('tetris', 'Tetris', '🟪', '#100e36', { heldEscape: true, landscapeHeight: 300 }),
  // Timed and memory games
  game('pattern-rep', 'Pattern Rep', '🎹', '#080e28'),
  game('arrow-swipe', 'Arrow Swipe', '🏹', '#080e29'),
  game('tower-blocks', 'Tower Blocks', '🧱', '#75d4ff', { light: true }),
  game('emoji-match', 'Emoji Match', '😀', '#93eaff', { light: true }),
  game('sequence-recall', 'Sequence Recall', '🔢', '#081329', { sandbox: 'allow-forms' }),
  game('shopping-spree', 'Shopping Spree', '🛒', '#effbf0', { light: true, sandbox: 'allow-forms' }),
  game('trivia-quiz', 'Trivia Quiz', '🏆', '#090d31'),
  game('pair-of-cards', 'Pair of Cards', '🃏', '#c9baff', { light: true }),
  // In landscape its 340 px Play button is wider than its column (60%) below 584 px.
  game('memorise-emoji', 'Memorise Emoji', '🦋', '#211156', { heldEscape: true, landscapeWidth: 590 }),
  game('picture-memory', 'Picture Memory', '🙂', '#101331', { sizedStart: true }),
  game('spot-the-difference', 'Spot the Difference', '🔍', '#f3faf9', { light: true }),
  // Games with their own Back control
  game('alphabet-match', 'Alphabet Match', '🔤', '#070c19', { exit: 'history' }),
  game('find-the-new-emoji', 'Find the New Emoji', '👀', '#101529', { exit: 'history' }),
  game('coloured-words', 'Coloured Words', '🎨', '#fffbee', { light: true, exit: 'link' }),
  // At 540 px or less its layout is for landscape, and cuts off holes on a narrow phone.
  game('whack-a-mole', 'Whack-a-Mole', '🔨', '#91d94a', { light: true, exit: 'idle-button', portraitHeight: 542 }),
]);
