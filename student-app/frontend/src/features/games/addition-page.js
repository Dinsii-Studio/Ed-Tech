/**
 * Addition, playable from Cognitive games → Math Games.
 *
 * The approved Addition Game frontend lives in ./addition/ (a copy of the
 * standalone web/ folder; only its asset paths, API prefix, startup and the
 * Switch button changed) and runs in a same-origin iframe, the same way
 * Memory Sequence and Adaptive Training do. Its Python engine runs on the same
 * origin under /api/cognitive-games/addition/ (see
 * student-app/backend/addition-game/run_student_app.py).
 *
 * This module only adds the Student App frame around it: a back bar in the
 * app's design, and sizing that keeps the game above the floating bottom nav.
 * The game's own login is not used: the game reads the signed-in student
 * through addition/js/studio-session.js. Questions, answer checking, hints,
 * scoring, mastery and stage unlocking all stay in the Python engine.
 */
import { button, el, sfx } from '../../shared/components/ui.js';

export const ADDITION_PATH = '/student/cognitive/addition';
export const ADDITION_ROUTE = `#${ADDITION_PATH}`;
export const ADDITION_GAME_URL = new URL('./addition/index.html', import.meta.url).href;
const COGNITIVE_ROUTE = '#/student/cognitive';

/*
 * Same back behaviour as Memory Sequence: if the student reached the game from
 * inside the app, Back steps through real history (so the browser's Back and
 * the in-app button agree); after a direct link or reload it goes to the
 * Cognitive catalogue. Registered at import time, before the router's own
 * hashchange listener, so it sees the change first.
 */
let cameFromApp = false;
globalThis.addEventListener?.('hashchange', (event) => {
  if (new URL(event.newURL).hash !== ADDITION_ROUTE) return;
  cameFromApp = new URL(event.oldURL).hash.startsWith('#/student/');
});

function goBack() {
  sfx('tap');
  if (cameFromApp && globalThis.history.length > 1) globalThis.history.back();
  else globalThis.location.hash = COGNITIVE_ROUTE;
}

export function renderAdditionPage() {
  const page = el('section', 'ms-page ad-page');
  page.setAttribute('aria-label', 'Addition');

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', '➕'), 'Addition');
  bar.append(back, title, el('span', 'ms-tag', '➕ Maths'));

  const stage = el('div', 'ms-stage');
  const loading = el('div', 'ms-loading');
  loading.append(el('span', '', '➕'), el('br'), 'Loading Addition…');
  const frame = el('iframe', 'ms-frame');
  frame.title = 'Addition game';
  frame.addEventListener('load', () => {
    loading.remove();
    frame.focus();
  });
  frame.src = ADDITION_GAME_URL;
  stage.append(loading, frame);
  page.append(bar, stage);

  /* Keep the game clear of the floating bottom nav at every screen size. */
  const fit = () => {
    const nav = document.querySelector('.student-nav');
    const navSpace = nav ? Math.max(0, Math.ceil(globalThis.innerHeight - nav.getBoundingClientRect().top)) : 0;
    page.style.setProperty('--ms-nav', `${navSpace}px`);
  };
  const mount = () => {
    if (!page.isConnected) return;
    fit();
    globalThis.addEventListener('resize', fit);
    // Leaving the route detaches the iframe, which discards the game window.
    const onRoute = () => {
      if (page.isConnected) return;
      globalThis.removeEventListener('resize', fit);
      globalThis.removeEventListener('hashchange', onRoute);
    };
    globalThis.addEventListener('hashchange', onRoute);
  };
  requestAnimationFrame(mount);

  return page;
}
