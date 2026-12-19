/**
 * Memory Sequence, playable from Cognitive games → Memory.
 *
 * The approved standalone game lives unchanged in ./memory-sequence/ (a
 * byte-for-byte copy of the original out/ folder) and runs in a same-origin
 * iframe, the same way the Neurobic and Habits pages do. This module only
 * adds the Student App frame around it: a back bar in the app's design, and
 * sizing that keeps the game above the floating bottom nav. Game rules,
 * scoring, adaptive difficulty, stats, history, sound and the Honey Bee tutor
 * all stay in memory-sequence/sequence.js.
 */
import { button, el, sfx } from '../../shared/components/ui.js';

export const MEMORY_SEQUENCE_PATH = '/student/cognitive/memory-sequence';
export const MEMORY_SEQUENCE_ROUTE = `#${MEMORY_SEQUENCE_PATH}`;
export const MEMORY_SEQUENCE_GAME_URL = new URL('./memory-sequence/index.html', import.meta.url).href;
const COGNITIVE_ROUTE = '#/student/cognitive';

/*
 * Remember whether the student reached the game from inside the app. If so,
 * the back button steps back through real history (so the browser's Back and
 * the in-app button agree); after a direct link or reload it goes to the
 * Cognitive catalogue instead. Registered at import time, before the router's
 * own hashchange listener, so it sees the change first.
 */
let cameFromApp = false;
globalThis.addEventListener?.('hashchange', (event) => {
  if (new URL(event.newURL).hash !== MEMORY_SEQUENCE_ROUTE) return;
  cameFromApp = new URL(event.oldURL).hash.startsWith('#/student/');
});

function goBack() {
  sfx('tap');
  if (cameFromApp && globalThis.history.length > 1) globalThis.history.back();
  else globalThis.location.hash = COGNITIVE_ROUTE;
}

export function renderMemorySequencePage() {
  const page = el('section', 'ms-page');
  page.setAttribute('aria-label', 'Memory Sequence');

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', '🔢'), 'Memory Sequence');
  bar.append(back, title, el('span', 'ms-tag', '🧠 Memory'));

  const stage = el('div', 'ms-stage');
  const loading = el('div', 'ms-loading');
  loading.append(el('span', '', '🔢'), el('br'), 'Loading Memory Sequence…');
  const frame = el('iframe', 'ms-frame');
  frame.title = 'Memory Sequence game';
  frame.setAttribute('allow', 'autoplay');
  frame.addEventListener('load', () => {
    loading.remove();
    frame.focus();
  });
  frame.src = MEMORY_SEQUENCE_GAME_URL;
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
