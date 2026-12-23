/**
 * The Back button shared by the full-page game wrappers.
 *
 * If the student opened the game from inside the app, Back steps through real
 * history, so the browser's Back and Forward agree with the in-app button.
 * After a direct link there is no app page to step back to, so Back replaces
 * the game's own history entry with the Cognitive catalogue.
 *
 * How the game was opened is stored in its history entry, not in a variable:
 * a reload, or returning to the entry with the browser's Back or Forward,
 * must not lose or change it.
 */
export const COGNITIVE_ROUTE = '#/student/cognitive';

const KEY = 'gameOpenedFromApp';

/**
 * Call once at import time, before the router adds its own hashchange
 * listener, so the entry is marked before the game renders.
 *
 * @param {Iterable<string>} routes hash routes of the game, e.g. '#/student/…'
 * @returns {() => void} leaves the game; never leaves the app
 */
export function createGameBack(routes, win = globalThis) {
  const gameRoutes = new Set(routes);

  const mark = (fromApp) => {
    const { history } = win;
    // An entry that is already marked is being revisited: keep its first answer.
    if (typeof history.state?.[KEY] === 'boolean') return;
    history.replaceState({ ...history.state, [KEY]: fromApp }, '');
  };

  // Loaded straight on the game: a direct link (or a reload, already marked).
  if (gameRoutes.has(win.location?.hash)) mark(false);
  win.addEventListener?.('hashchange', (event) => {
    if (!gameRoutes.has(new URL(event.newURL).hash)) return;
    mark(new URL(event.oldURL).hash.startsWith('#/student/'));
  });

  return () => {
    if (win.history.state?.[KEY] === true) win.history.back();
    // Absolute on purpose: a game's own Back arrow calls this from its iframe, and
    // location.replace() resolves a relative URL against the calling page.
    else win.location.replace(new URL(COGNITIVE_ROUTE, win.location.href).href);
  };
}
