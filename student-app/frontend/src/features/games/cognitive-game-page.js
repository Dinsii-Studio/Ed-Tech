/**
 * Shared page for the approved standalone cognitive games (cognitive-games.js).
 *
 * Works like the Schulte Table page: the unchanged game runs in an iframe, and
 * this module only adds the Student App frame around it: a back bar in the
 * app's design, and sizing that keeps the game above the floating bottom nav.
 * On short screens the nav is hidden while a game is open (cognitive.css).
 * Rules, scoring, timing, sounds and tours all stay in the game's own files.
 *
 * Student data isolation: the games save scores, settings and unfinished
 * boards in localStorage under fixed names, which every student using the same
 * browser would share. The frame is therefore sandboxed without
 * `allow-same-origin`, so a game has no access to browser storage. The games
 * already handle that and keep everything in memory until the student leaves.
 * Do not add `allow-same-origin`: saved results need the approved backend and
 * authentication contract first.
 *
 * Leaving the route removes the iframe, which ends the game's timers, sounds,
 * workers and listeners with it.
 */
import { button, el, sfx, toast } from '../../shared/components/ui.js';
import { cognitiveCategories } from './cognitive-data.js';
import { withHeldEscape } from './cognitive-game-escape.js';
import { GAME_EXIT_MESSAGE, withExitAdapter } from './cognitive-game-exit.js';
import { GAME_START_MESSAGE, withSizedStart } from './cognitive-game-start.js';
import { COGNITIVE_GAMES } from './cognitive-games.js';
import { createGameBack } from './game-back.js';

export const NOT_SAVED_NOTICE = 'Scores and unfinished games are not saved when you leave.';
const LOAD_ERROR = 'This game could not load. Go back and try again.';

/* Registered at import time, before the router's own hashchange listener. */
const leaveGame = createGameBack(COGNITIVE_GAMES.map(({ route }) => route));

function goBack() {
  sfx('tap');
  leaveGame();
}

/** The first catalogue category that lists the game. */
const categoryOf = (game) => cognitiveCategories.find(({ games }) => games.some(({ link }) => link === game.route));

/** Scale that gives a frame of this size the game's least portrait height, or its least landscape width and height. */
export function frameScale({ portraitHeight, landscapeWidth, landscapeHeight }, width, height) {
  if (width > 0 && width < height && height < portraitHeight) return height / portraitHeight;
  if (height > 0 && width > height) return Math.min(1, width / landscapeWidth, height / landscapeHeight);
  return 1;
}

/** The in-memory addition the game needs (see cognitive-games.js), or null to open its file as it is. */
function adapterFor(game) {
  if (game.exit) return (html) => withExitAdapter(html, game.url, game.exit);
  if (game.sizedStart) return (html) => withSizedStart(html, game.url);
  if (game.heldEscape) return (html) => withHeldEscape(html, game.url);
  return null;
}

export function renderCognitiveGamePage(game) {
  const page = el('section', 'ms-page cx-page');
  page.setAttribute('aria-label', game.name);
  page.dataset.game = game.id;

  const bar = el('div', 'ms-bar');
  const back = button('', 'student-pill ms-back', goBack);
  back.setAttribute('aria-label', 'Back to Cognitive games');
  back.append(el('span', 'ms-back__arrow', '←'), el('span', 'ms-back__label', 'Cognitive'));
  const title = el('h1', 'ms-title');
  title.append(el('span', 'ms-title__icon', game.icon), game.name);
  bar.append(back, title);
  const category = categoryOf(game);
  if (category) {
    const tag = el('span', 'ms-tag cx-tag', `${category.icon} ${category.name}`);
    tag.style.color = category.shade;
    bar.append(tag);
  }

  const stage = el('div', 'ms-stage');
  stage.style.background = game.background;
  const loading = el('div', `ms-loading${game.light ? '' : ' cx-loading--on-dark'}`);
  loading.append(el('span', '', game.icon), el('br'), `Loading ${game.name}…`);
  const frame = el('iframe', 'ms-frame');
  frame.title = `${game.name} game`;
  frame.setAttribute('sandbox', ['allow-scripts', game.sandbox].filter(Boolean).join(' '));
  frame.setAttribute('allow', 'autoplay');
  frame.addEventListener('load', () => {
    // The start guard says when its game is ready.
    if (!game.sizedStart) loading.remove();
    frame.focus();
  });
  stage.append(loading);
  page.append(bar, stage);

  /* The game's own Back control (exit adapter), or whether the game started (start guard). */
  const onMessage = (event) => {
    if (!event.source || event.source !== frame.contentWindow) return;
    if (game.exit && event.data?.type === GAME_EXIT_MESSAGE) goBack();
    if (game.sizedStart && event.data?.type === GAME_START_MESSAGE) {
      if (event.data.started) loading.remove();
      else loading.textContent = LOAD_ERROR;
    }
  };
  const adapt = adapterFor(game);
  if (adapt) {
    // Before the frame loads: the start guard can answer before the page is mounted.
    globalThis.addEventListener('message', onMessage);
    fetch(game.url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      })
      .then((html) => {
        frame.srcdoc = adapt(html);
        stage.append(frame);
      })
      .catch(() => { loading.textContent = LOAD_ERROR; });
  } else {
    frame.src = game.url;
    stage.append(frame);
  }

  /* Keep the game clear of the floating bottom nav, unless short screens hide it. */
  const fit = () => {
    const nav = document.querySelector('.student-nav');
    const shown = nav && nav.getClientRects().length > 0;
    const navSpace = shown ? Math.max(0, Math.ceil(globalThis.innerHeight - nav.getBoundingClientRect().top)) : 0;
    page.style.setProperty('--ms-nav', `${navSpace}px`);
    const scale = frameScale(game, stage.clientWidth, stage.clientHeight);
    const size = scale < 1 ? `${100 / scale}%` : '';
    Object.assign(frame.style, { width: size, height: size, transformOrigin: '0 0', transform: scale < 1 ? `scale(${scale})` : '' });
  };
  const mount = () => {
    if (!page.isConnected) {
      globalThis.removeEventListener('message', onMessage);
      return;
    }
    fit();
    toast(NOT_SAVED_NOTICE);
    globalThis.addEventListener('resize', fit);
    const onRoute = () => {
      if (page.isConnected) return;
      globalThis.removeEventListener('resize', fit);
      globalThis.removeEventListener('message', onMessage);
      globalThis.removeEventListener('hashchange', onRoute);
    };
    globalThis.addEventListener('hashchange', onRoute);
  };
  requestAnimationFrame(mount);

  return page;
}
