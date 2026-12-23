/**
 * Pranayama breathing exercises, playable from Cognitive games → Breathing
 * exercises.
 *
 * The six QA-verified standalone exercises (Phase 2) live in ./pranayama/<id>/
 * and run in a same-origin iframe, the same way Mindfulness, Memory Sequence
 * and Adaptive Training do. Their breathing patterns, timings, animations,
 * illustrations, chimes, help and tours all stay in those files; this module
 * only adds the Student App frame around them:
 *
 * - a back bar in the app's design, sized to stay above the floating nav;
 * - the approved safety reminder, shown each time an exercise opens;
 * - a host-controlled exit (guardExerciseWindow, below);
 * - focus kept in the exercise when the student presses the app's own
 *   non-interactive chrome (keepExerciseFocus, below; B9).
 *
 * Why the exit guard: every exercise's own Back arrow ends with
 * `history.back()` when `history.length > 1`, and otherwise shows a
 * "close this tab" hint, opens help, or probes `../../games.php`. Inside an
 * iframe `history` is the whole tab's history, so that Back could leave the
 * Student App (after a direct link from another site) or probe a page that
 * does not exist here. The guard, installed on the exercise's window before
 * the student can touch it, routes that final step to the app's own Back
 * instead. Each exercise still decides when to leave, the same way in all
 * six (Stage 4 corrective pass, approved D-S4-03): Back during a session
 * resets that session, as the exercise's own Reset button does, and only Back
 * from the idle screen exits to the Cognitive screen. (Before that pass,
 * 4-7-8, Deep and Gentle Rhythm left on the first Back even mid-session, as
 * their standalone builds do; their Back handlers now reset first.) Like the
 * Adaptive Training theme adapter, the exit guard works from the host through
 * the same-origin window.
 *
 * Leaving the route detaches the iframe, which discards the exercise's window:
 * its audio, timers and animation frames end with it, so reopening always
 * starts one fresh instance.
 */
import { button, el, sfx } from '../../shared/components/ui.js';

const COGNITIVE_ROUTE = '#/student/cognitive';
/** The catalogue row the exercises are chosen from (cognitive-data.js). */
export const BREATHING_CATEGORY = 'Breathing exercises';

/** Approved wording (Stage 2 approval, D4). Do not edit without approval. */
export const SAFETY_NOTICE = 'A gentle reminder: Breathe comfortably and follow the on-screen pace. '
  + 'Never force your breathing or extend a breathing pause beyond what feels comfortable. '
  + 'Stop the exercise and breathe normally if you feel dizzy, uncomfortable or short of breath. '
  + 'Tell a trusted adult if you continue to feel unwell.';

/**
 * The six exercises, in catalogue order. `name` is the catalogue card name
 * (cognitive-data.js); `frameTitle` describes the iframe for screen readers.
 */
export const PRANAYAMA_EXERCISES = Object.freeze([
  ['belly', 'Belly Bee Breathing', '🫁'],
  ['box', 'Box Breathing', '🟦'],
  ['4-7-8', '4-7-8 Breathing', '🌬️'],
  ['deep', 'Deep Breathing', '🍃'],
  ['lip', 'Pursed-Lip Breathing', '😗'],
  ['gentle', 'Gentle Rhythm Breathing', '🧊'],
].map(([id, name, icon]) => Object.freeze({
  id,
  name,
  icon,
  path: `/student/cognitive/breathing/${id}`,
  route: `#/student/cognitive/breathing/${id}`,
  url: new URL(`./pranayama/${id}/index.html`, import.meta.url).href,
  frameTitle: `${name} exercise`,
})));

const ROUTES = new Set(PRANAYAMA_EXERCISES.map(({ route }) => route));
export const pranayamaExercise = (id) => PRANAYAMA_EXERCISES.find((exercise) => exercise.id === id) ?? null;

/*
 * Same back behaviour as Mindfulness and Memory Sequence: if the student
 * reached the exercise from inside the app, Back steps through real history
 * (so the browser's Back and the in-app buttons agree); after a direct link or
 * reload it goes to the Cognitive catalogue. Registered at import time, before
 * the router's own hashchange listener, so it sees the change first.
 */
let cameFromApp = false;
globalThis.addEventListener?.('hashchange', (event) => {
  if (!ROUTES.has(new URL(event.newURL).hash)) return;
  cameFromApp = new URL(event.oldURL).hash.startsWith('#/student/');
});

/** After returning, bring the Breathing exercises row (the exercise selection) into view. */
function showBreathingRow() {
  let tries = 0;
  const find = () => {
    const row = [...document.querySelectorAll('section.cg-c')].find((section) => section.getAttribute('aria-label') === BREATHING_CATEGORY);
    if (!row) {
      if (++tries < 30) requestAnimationFrame(find);
      return;
    }
    const header = document.querySelector('.student-header');
    const offset = (header?.getBoundingClientRect().bottom ?? 0) + 8;
    globalThis.scrollTo({ top: row.getBoundingClientRect().top + globalThis.scrollY - offset, behavior: 'auto' });
  };
  const onRoute = () => {
    globalThis.removeEventListener('hashchange', onRoute);
    if (globalThis.location.hash === COGNITIVE_ROUTE) requestAnimationFrame(find);
  };
  globalThis.addEventListener('hashchange', onRoute);
}

/** The app's Back: real history when the student came from the app, else the catalogue. Never leaves the app. */
export function exitExercise() {
  showBreathingRow();
  if (cameFromApp && globalThis.history.length > 1) globalThis.history.back();
  else globalThis.location.hash = COGNITIVE_ROUTE;
}

/**
 * Host-controlled exit for one loaded exercise window (same origin).
 * - `history.back()` from the exercise becomes `exit()`;
 * - `history.length` reads 2, so every exercise takes its own "leave" branch
 *   (never the "close this tab" hint, the help fallback or the games.php probe);
 * - 4-7-8's Back link points at the app, so a middle-click cannot open a
 *   missing games.php.
 * Returns false when the window cannot be guarded.
 */
export function guardExerciseWindow(win, { exit, exitHref }) {
  const history = win?.history;
  if (!history || !win.document) return false;
  Object.defineProperty(history, 'back', { configurable: true, value: () => exit() });
  Object.defineProperty(history, 'length', { configurable: true, get: () => 2 });
  const back = win.document.getElementById?.('back');
  if (back && back.tagName === 'A') back.setAttribute('href', exitHref);
  return true;
}

/** Elements of the Student App that should still take focus when pressed. */
const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable]';

/**
 * B9 (Deep pauses on window blur): pressing the Student App's own
 * non-interactive chrome around the frame (title, bar, page margins) would
 * move focus out of the exercise and blur its window. While an exercise is
 * open, such presses keep focus where it is. Buttons and links still take
 * focus as usual, and a real window blur (switching apps or tabs) still
 * reaches the exercise, as when standalone.
 */
export function keepExerciseFocus(event) {
  if (event.button === 0 && !event.target?.closest?.(FOCUSABLE)) event.preventDefault();
}

/** True when the frame shows its own exercise page (and is readable, i.e. same origin). */
export function isExerciseDocument(frame, url) {
  try {
    const href = frame.contentWindow?.location.href;
    return Boolean(href) && href.split('#')[0] === url;
  } catch {
    return false;
  }
}

export function renderPranayamaPage(exercise) {
  const page = el('section', 'ms-page pf-page');
  page.setAttribute('aria-label', exercise.name);
  page.dataset.exercise = exercise.id;

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', () => { sfx('tap'); exitExercise(); });
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', exercise.icon), exercise.name);
  bar.append(back, title, el('span', 'ms-tag pf-tag', '🌬️ Breathing'));

  const stage = el('div', 'ms-stage pf-stage');
  const loading = el('div', 'ms-loading pf-loading');
  loading.append(el('span', '', exercise.icon), el('br'), `Loading ${exercise.name}…`);

  /* Safety reminder: shown every time an exercise opens; the exercise stays inert behind it. */
  const notice = el('div', 'pf-notice');
  notice.setAttribute('role', 'region');
  notice.setAttribute('aria-label', 'Safety reminder');
  const card = el('div', 'pf-notice__card');
  const [lead, ...rest] = SAFETY_NOTICE.split(': ');
  const textNode = el('p', 'pf-notice__text');
  textNode.id = 'pf-notice-text';
  textNode.append(el('strong', '', `${lead}:`), ` ${rest.join(': ')}`);
  const ok = button('Got it', 'student-pill pf-notice__ok', () => {
    sfx('tap');
    notice.remove();
    frame.inert = false;
    frame.removeAttribute('aria-hidden');
    if (ready) frame.focus();
  });
  ok.setAttribute('aria-describedby', 'pf-notice-text');
  card.append(el('span', 'pf-notice__icon', '🌿'), textNode, ok);
  notice.append(card);

  const frame = el('iframe', 'ms-frame pf-frame');
  frame.title = exercise.frameTitle;
  frame.setAttribute('allow', 'autoplay');
  frame.inert = true;
  frame.setAttribute('aria-hidden', 'true');
  let ready = false;
  frame.addEventListener('load', () => {
    if (!isExerciseDocument(frame, exercise.url)) {
      // Never expected: the exercise navigated its frame somewhere else. Put it back.
      try { frame.contentWindow.location.replace(exercise.url); } catch { frame.src = exercise.url; }
      return;
    }
    guardExerciseWindow(frame.contentWindow, {
      exit: () => { sfx('tap'); exitExercise(); },
      exitHref: new URL(COGNITIVE_ROUTE, globalThis.location.href).href,
    });
    ready = true;
    loading.remove();
    if (!notice.isConnected) frame.focus();
  });
  frame.src = exercise.url;
  stage.append(loading, frame, notice);
  page.append(bar, stage);

  /* Keep the exercise clear of the floating bottom nav at every screen size. */
  const fit = () => {
    const nav = document.querySelector('.student-nav');
    // On short screens (phone landscape, small portrait phones) the nav is hidden for exercises (cognitive.css).
    const shown = nav && nav.getClientRects().length > 0;
    const navSpace = shown ? Math.max(0, Math.ceil(globalThis.innerHeight - nav.getBoundingClientRect().top)) : 0;
    page.style.setProperty('--ms-nav', `${navSpace}px`);
  };
  const mount = () => {
    if (!page.isConnected) return;
    fit();
    ok.focus();
    globalThis.addEventListener('resize', fit);
    document.addEventListener('mousedown', keepExerciseFocus);
    const onRoute = () => {
      if (page.isConnected) return;
      globalThis.removeEventListener('resize', fit);
      document.removeEventListener('mousedown', keepExerciseFocus);
      globalThis.removeEventListener('hashchange', onRoute);
    };
    globalThis.addEventListener('hashchange', onRoute);
  };
  requestAnimationFrame(mount);

  return page;
}
