/**
 * Mindfulness (DINSII Mindfulness sound player), playable from
 * Cognitive games → Mindfulness.
 *
 * The QA-approved standalone build lives unchanged in ./mindfulness/ (a
 * byte-for-byte copy of example.html, dinsii-player.js and assets/, checked by
 * SHA-256 in tests/mindfulness.test.mjs) and runs in a same-origin iframe, the
 * same way Memory Sequence and Adaptive Training do. The 11 sounds, scenes,
 * playback, volume and mute, session timer, focus mode, dialogs, keyboard
 * handling and the B1 loading fix all stay in mindfulness/dinsii-player.js.
 *
 * Running it in its own document keeps the player as approved: its
 * `document.currentScript` asset lookup, its 100svh height (the iframe's
 * height) and its global <dinsii-player> registration never meet the app.
 *
 * This module only adds the Student App frame around it: a back bar in the
 * app's design, and sizing that keeps the player above the floating bottom
 * nav. Leaving the route detaches the iframe, which discards the player's
 * window: its audio element, timer and animations end with it, so reopening
 * always starts one fresh instance.
 */
import { button, el, sfx } from '../../shared/components/ui.js';

export const MINDFULNESS_PATH = '/student/cognitive/mindfulness';
export const MINDFULNESS_ROUTE = `#${MINDFULNESS_PATH}`;
export const MINDFULNESS_GAME_URL = new URL('./mindfulness/example.html', import.meta.url).href;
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
  if (new URL(event.newURL).hash !== MINDFULNESS_ROUTE) return;
  cameFromApp = new URL(event.oldURL).hash.startsWith('#/student/');
});

function goBack() {
  sfx('tap');
  if (cameFromApp && globalThis.history.length > 1) globalThis.history.back();
  else globalThis.location.hash = COGNITIVE_ROUTE;
}

export function renderMindfulnessPage() {
  const page = el('section', 'ms-page mf-page');
  page.setAttribute('aria-label', 'Mindfulness');

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', '🧘'), 'Mindfulness');
  bar.append(back, title, el('span', 'ms-tag mf-tag', '🧘 Mindfulness'));

  const stage = el('div', 'ms-stage mf-stage');
  const loading = el('div', 'ms-loading mf-loading');
  loading.append(el('span', '', '🧘'), el('br'), 'Loading Mindfulness…');
  const frame = el('iframe', 'ms-frame mf-frame');
  frame.title = 'Mindfulness sound player';
  frame.setAttribute('allow', 'autoplay');
  frame.addEventListener('load', () => {
    loading.remove();
    frame.focus();
  });
  frame.src = MINDFULNESS_GAME_URL;
  stage.append(loading, frame);
  page.append(bar, stage);

  /* Keep the player clear of the floating bottom nav at every screen size. */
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
