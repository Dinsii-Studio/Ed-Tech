/**
 * Adaptive Training (DINSII Dual N-Back), playable from Cognitive games → Memory.
 *
 * The QA-approved standalone game lives unchanged in ./adaptive-training/ (a
 * byte-for-byte copy of the standalone source) and runs in a same-origin
 * iframe, the same way Memory Sequence does. The adaptive engine, 100 levels,
 * N-back progression, sequence/lure generation, timing, scoring, XP, mastery,
 * guided practice, tutor tour and Bee coach all stay in
 * adaptive-training/DINSII-Shape-Studio.html.
 *
 * This module only adds the Student App frame around it:
 * - a back bar in the app's design, and sizing that keeps the game above the
 *   floating bottom nav;
 * - a presentation-only theme adapter. It adds the Dinsii login-page theme
 *   (adaptive-training/dinsii-theme.css) to the game document, and the
 *   matching gameplay theme (adaptive-training/dinsii-theme-frame.css) to each
 *   gameplay frame the game creates. Only <style> elements are added: no game
 *   script, value or timer is touched, and if a stylesheet cannot be loaded the
 *   game still runs with its original look.
 */
import { button, el, sfx } from '../../shared/components/ui.js';

export const ADAPTIVE_TRAINING_PATH = '/student/cognitive/adaptive-training';
export const ADAPTIVE_TRAINING_ROUTE = `#${ADAPTIVE_TRAINING_PATH}`;
export const ADAPTIVE_TRAINING_GAME_URL = new URL('./adaptive-training/DINSII-Shape-Studio.html', import.meta.url).href;
export const ADAPTIVE_TRAINING_THEME_URL = new URL('./adaptive-training/dinsii-theme.css', import.meta.url).href;
export const ADAPTIVE_TRAINING_FRAME_THEME_URL = new URL('./adaptive-training/dinsii-theme-frame.css', import.meta.url).href;
const COGNITIVE_ROUTE = '#/student/cognitive';
const THEME_ID = 'dinsii-student-theme';
/** The game's gameplay/tutor iframe (see game() in the standalone source). */
const GAMEPLAY_FRAME_ID = 'training';

/*
 * Same back behaviour as Memory Sequence: if the student reached the game from
 * inside the app, Back steps through real history (so the browser's Back and
 * the in-app button agree); after a direct link or reload it goes to the
 * Cognitive catalogue. Registered at import time, before the router's own
 * hashchange listener, so it sees the change first.
 */
let cameFromApp = false;
globalThis.addEventListener?.('hashchange', (event) => {
  if (new URL(event.newURL).hash !== ADAPTIVE_TRAINING_ROUTE) return;
  cameFromApp = new URL(event.oldURL).hash.startsWith('#/student/');
});

function goBack() {
  sfx('tap');
  if (cameFromApp && globalThis.history.length > 1) globalThis.history.back();
  else globalThis.location.hash = COGNITIVE_ROUTE;
}

/* ---------- presentation-only theme adapter ---------- */

let themeText = null;
/** Both theme stylesheets as text, fetched once per app load. Never rejects. */
function loadThemes() {
  themeText ??= Promise.all([ADAPTIVE_TRAINING_THEME_URL, ADAPTIVE_TRAINING_FRAME_THEME_URL].map((url) => fetch(url)
    .then((response) => (response.ok ? response.text() : ''))
    .catch(() => '')))
    .then(([page, frame]) => ({ page, frame }));
  return themeText;
}

/** The Student App's web fonts (same URL as frontend/index.html). */
export const APP_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@600;700;800&family=Quicksand:wght@600;700&display=swap';

/**
 * Returns the gameplay document with the theme <style> added after the game's
 * own styles (just before its first <header>), so it wins the cascade without
 * !important. The font stylesheet goes at the very end, after the game's
 * script, so the script never waits for it. Anything that does not look like
 * the gameplay document is returned unchanged.
 */
export function withFrameTheme(html, css) {
  if (!css || typeof html !== 'string' || html.includes(`id="${THEME_ID}"`)) return html;
  const at = html.indexOf('<header>');
  if (at < 0) return html;
  return `${html.slice(0, at)}<style id="${THEME_ID}">${css}</style>${html.slice(at)}`
    + `<link rel="stylesheet" href="${APP_FONTS_URL}">`;
}

/**
 * Themes one loaded game window. The outer game document gets a <style>
 * element. Gameplay frames are written by the game with `iframe.srcdoc = …`;
 * the srcdoc setter of that window is wrapped so the gameplay document is
 * parsed with its theme already present: no flash, and nothing waits on a
 * network request after the round has started.
 */
export function applyGameTheme(win, { page, frame }) {
  const doc = win?.document;
  if (!doc?.head) return false;
  if (page && !doc.getElementById(THEME_ID)) {
    const style = doc.createElement('style');
    style.id = THEME_ID;
    style.textContent = page;
    doc.head.append(style);
  }
  const proto = win.HTMLIFrameElement?.prototype;
  const native = proto && Object.getOwnPropertyDescriptor(proto, 'srcdoc');
  if (frame && native?.set && !native.set.dinsiiThemed) {
    const set = function setSrcdoc(value) {
      native.set.call(this, this.id === GAMEPLAY_FRAME_ID ? withFrameTheme(value, frame) : value);
    };
    set.dinsiiThemed = true;
    Object.defineProperty(proto, 'srcdoc', { ...native, set });
  }
  return true;
}

/* ---------- page ---------- */

export function renderAdaptiveTrainingPage() {
  const page = el('section', 'ms-page at-page');
  page.setAttribute('aria-label', 'Adaptive Training');

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', '🎯'), 'Adaptive Training');
  bar.append(back, title, el('span', 'ms-tag at-tag', '🧠 Memory'));

  const stage = el('div', 'ms-stage at-stage');
  const loading = el('div', 'ms-loading');
  loading.append(el('span', '', '🎯'), el('br'), 'Loading Adaptive Training…');
  const frame = el('iframe', 'ms-frame at-frame');
  frame.title = 'Adaptive Training game';
  frame.setAttribute('allow', 'autoplay');
  const themes = loadThemes();
  frame.addEventListener('load', async () => {
    applyGameTheme(frame.contentWindow, await themes);
    // The game may have been closed while the theme was loading.
    if (!frame.isConnected) return;
    loading.remove();
    frame.classList.add('is-ready');
    frame.focus();
  });
  frame.src = ADAPTIVE_TRAINING_GAME_URL;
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
    // Leaving the route detaches the iframe, which discards the game window:
    // its timers, Bee animation frames, audio and listeners all end with it.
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
