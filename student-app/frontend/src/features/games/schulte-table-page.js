/**
 * Schulte Table, playable from Cognitive games → Attention and Visuospatial.
 *
 * The approved standalone game lives unchanged in ./schulte-table/ (a
 * byte-for-byte copy of the QA-accepted build) and runs in an iframe, the same
 * way Memory Sequence and Mindfulness do. This module only adds the Student App
 * frame around it: a back bar in the app's design, and sizing that keeps the
 * game above the floating bottom nav. On short screens the nav is hidden while
 * the game is open (cognitive.css). Grid, sequences, timing, scoring, sounds
 * and the tour all stay in schulte-table/script.js.
 *
 * Student data isolation: the game saves its best times and settings in
 * localStorage under fixed names, which every student using the same browser
 * would share. The frame is therefore sandboxed without `allow-same-origin`, so
 * the game has no access to browser storage. It already handles that case (its
 * storage calls are in try/catch) and keeps best times and settings in memory
 * until the student leaves. Do not add `allow-same-origin`: saved results need
 * the approved backend and authentication contract first.
 */
import { button, el, sfx } from '../../shared/components/ui.js';
import { createGameBack } from './game-back.js';

export const SCHULTE_TABLE_PATH = '/student/cognitive/schulte-table';
export const SCHULTE_TABLE_ROUTE = `#${SCHULTE_TABLE_PATH}`;
export const SCHULTE_TABLE_GAME_URL = new URL('./schulte-table/index.html', import.meta.url).href;

/* Registered at import time, before the router's own hashchange listener. */
const leaveGame = createGameBack([SCHULTE_TABLE_ROUTE]);

function goBack() {
  sfx('tap');
  leaveGame();
}

export function renderSchulteTablePage() {
  const page = el('section', 'ms-page st-page');
  page.setAttribute('aria-label', 'Schulte Table');

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', '🔢'), 'Schulte Table');
  bar.append(back, title, el('span', 'ms-tag st-tag', '🎯 Attention'));

  const stage = el('div', 'ms-stage st-stage');
  const loading = el('div', 'ms-loading st-loading');
  loading.append(el('span', '', '🔢'), el('br'), 'Loading Schulte Table…');
  const frame = el('iframe', 'ms-frame');
  frame.title = 'Schulte Table game';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', 'autoplay');
  frame.addEventListener('load', () => {
    loading.remove();
    frame.focus();
  });
  frame.src = SCHULTE_TABLE_GAME_URL;
  stage.append(loading, frame);
  page.append(bar, stage);

  /* Keep the game clear of the floating bottom nav, unless short screens hide it. */
  const fit = () => {
    const nav = document.querySelector('.student-nav');
    const shown = nav && nav.getClientRects().length > 0;
    const navSpace = shown ? Math.max(0, Math.ceil(globalThis.innerHeight - nav.getBoundingClientRect().top)) : 0;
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
