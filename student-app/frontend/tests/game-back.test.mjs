import test from 'node:test';
import assert from 'node:assert/strict';
import { COGNITIVE_ROUTE, createGameBack } from '../src/features/games/game-back.js';

const GAME = '#/student/cognitive/example';
const ORIGIN = 'https://app.test/';

/** One browser tab: a history stack that survives reloads, and a page that does not. */
function tab(firstHash) {
  const entries = [{ hash: firstHash, state: null }];
  let index = 0;
  let listeners = [];
  const moveTo = (change) => {
    const oldURL = ORIGIN + entries[index].hash;
    change();
    const newURL = ORIGIN + entries[index].hash;
    if (newURL !== oldURL) for (const listener of listeners) listener({ oldURL, newURL });
  };
  const step = (by) => { if (entries[index + by]) moveTo(() => { index += by; }); };
  const win = {
    location: {
      get hash() { return entries[index].hash; },
      get href() { return ORIGIN + entries[index].hash; },
      replace: (url) => {
        // Throws on a relative URL: from a game's iframe it would open the wrong page.
        const target = new URL(url);
        assert.equal(target.origin + target.pathname, ORIGIN);
        moveTo(() => { entries[index] = { hash: target.hash, state: null }; });
      },
    },
    history: {
      get state() { return entries[index].state; },
      replaceState: (state) => { entries[index].state = structuredClone(state); },
      back: () => step(-1),
    },
    addEventListener: (type, listener) => { if (type === 'hashchange') listeners.push(listener); },
  };
  const load = () => { listeners = []; return createGameBack([GAME], win); };
  return {
    win,
    load,
    open: (hash) => moveTo(() => { entries.splice(++index, Infinity, { hash, state: null }); }),
    browserBack: () => step(-1),
    browserForward: () => step(1),
    hashes: () => entries.map(({ hash }) => hash),
    get hash() { return entries[index].hash; },
  };
}

test('opened from the app: Back steps through history and Forward returns to the game', () => {
  const t = tab(COGNITIVE_ROUTE);
  const goBack = t.load();
  t.open(GAME);
  goBack();
  assert.equal(t.hash, COGNITIVE_ROUTE);
  assert.deepEqual(t.hashes(), [COGNITIVE_ROUTE, GAME]);
  t.browserForward();
  assert.equal(t.hash, GAME);
});

test('a reload inside the game does not add a history entry on Back', () => {
  const t = tab(COGNITIVE_ROUTE);
  t.load();
  t.open(GAME);
  const goBack = t.load();
  goBack();
  assert.equal(t.hash, COGNITIVE_ROUTE);
  assert.deepEqual(t.hashes(), [COGNITIVE_ROUTE, GAME]);
});

test('direct link: Back replaces the game with the catalogue, also after a reload', () => {
  for (const reloads of [0, 1]) {
    const t = tab(GAME);
    let goBack = t.load();
    for (let i = 0; i < reloads; i++) goBack = t.load();
    goBack();
    assert.deepEqual(t.hashes(), [COGNITIVE_ROUTE]);
  }
});

test('direct link, another app page, browser Back: the in-app Back still stays in the app', () => {
  const t = tab('#outside');
  t.open(GAME);
  const goBack = t.load();
  t.open('#/student/today');
  t.browserBack();
  assert.equal(t.hash, GAME);
  goBack();
  assert.equal(t.hash, COGNITIVE_ROUTE);
});

test('a route change from outside the student area counts as a direct link', () => {
  const t = tab('#/login');
  const goBack = t.load();
  t.open(GAME);
  goBack();
  assert.deepEqual(t.hashes(), ['#/login', COGNITIVE_ROUTE]);
});

test('existing history state is kept, and other routes are never marked', () => {
  const t = tab(COGNITIVE_ROUTE);
  t.load();
  t.open('#/student/today');
  assert.equal(t.win.history.state, null);
  const direct = tab(GAME);
  direct.win.history.replaceState({ other: 1 });
  direct.load();
  assert.equal(direct.win.history.state.other, 1);
});

test('importing without a browser is harmless', () => {
  assert.equal(typeof createGameBack([GAME], {}), 'function');
});
