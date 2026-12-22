import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { GAME_LINKS, cognitiveCategories, searchGames } from '../src/features/games/cognitive-data.js';
import { MEMORY_SEQUENCE_GAME_URL, MEMORY_SEQUENCE_PATH, MEMORY_SEQUENCE_ROUTE } from '../src/features/games/memory-sequence-page.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const gameDir = new URL('../src/features/games/memory-sequence/', import.meta.url);
const gameFile = (name) => new URL(name, gameDir);

/** Loads the unchanged game script the way the standalone tests require() it. */
function loadGame() {
  const module = { exports: {} };
  vm.runInNewContext(readFileSync(gameFile('sequence.js'), 'utf8'), { module, Date, Math, JSON, Number, Array, Object });
  return module.exports;
}

test('Memory sequence tile links to its own student route', () => {
  const memory = cognitiveCategories.find(({ name }) => name === 'Memory');
  const game = memory.games.find(({ name }) => name === 'Memory sequence');
  assert.equal(game.status, 'playable');
  assert.equal(game.link, MEMORY_SEQUENCE_ROUTE);
  assert.equal(GAME_LINKS['Memory sequence'], `#${MEMORY_SEQUENCE_PATH}`);
  assert.equal(searchGames('memory sequence')[0].game.link, MEMORY_SEQUENCE_ROUTE);
});

test('game route is a student route under Cognitive, not a new nav tab', () => {
  const route = resolveRoute(MEMORY_SEQUENCE_PATH);
  assert.equal(route.path, MEMORY_SEQUENCE_PATH);
  assert.equal(route.audience, 'student');
  assert.equal(route.tab, '/student/cognitive');
  assert.equal(typeof route.render, 'function');
  assert.ok(!studentPages.some(({ path }) => path === MEMORY_SEQUENCE_PATH));
  assert.equal(studentGamePages.filter(({ path }) => path === MEMORY_SEQUENCE_PATH).length, 1);
});

test('game route uses the same student guard as every other student page', () => {
  const student = { role: 'student', setupComplete: true };
  assert.equal(guardAppRoute(MEMORY_SEQUENCE_PATH, student), null);
  assert.equal(guardAppRoute(MEMORY_SEQUENCE_PATH, null), guardAppRoute('/student/cognitive', null));
  assert.equal(guardAppRoute(MEMORY_SEQUENCE_PATH, { role: 'parent', setupComplete: true }), guardAppRoute('/student/cognitive', { role: 'parent', setupComplete: true }));
});

test('integrated game files are present and every relative asset resolves', () => {
  assert.ok(MEMORY_SEQUENCE_GAME_URL.endsWith('/src/features/games/memory-sequence/index.html'));
  for (const name of ['index.html', 'sequence.js', 'sequence.css', 'pastel-sky.svg']) assert.ok(existsSync(gameFile(name)), name);
  const html = readFileSync(gameFile('index.html'), 'utf8');
  const css = readFileSync(gameFile('sequence.css'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^":#]+?)(?:\?[^"]*)?"/g), ...css.matchAll(/url\(([^)#"']+)\)/g)].map(([, ref]) => ref);
  assert.ok(refs.includes('sequence.js') && refs.includes('sequence.css') && refs.includes('pastel-sky.svg'));
  for (const ref of refs) assert.ok(existsSync(gameFile(ref)), `missing ${ref}`);
});

test('integrated game logic is the original: patterns, taps, speed and adaptive start', () => {
  const S = loadGame();
  const fixed = () => 0.6;
  assert.deepEqual([...S.nextPattern([0, 1], fixed)], [0, 1, 2]);
  assert.equal(S.initialPattern(3, fixed).length, 3);
  assert.equal(S.checkTap([0, 1], 0, 0), 'match');
  assert.equal(S.checkTap([0, 1], 1, 1), 'round');
  assert.equal(S.checkTap([0, 1], 1, 3), 'miss');
  assert.equal(S.flashMs(1), 645);
  assert.equal(S.flashMs(100), 440);
  assert.deepEqual({ ...S.levelAfter(3, 0, 5, true) }, { start: 5, misses: 0 });
  assert.deepEqual({ ...S.levelAfter(3, 0, 0, true) }, { start: 3, misses: 1 });
  assert.deepEqual({ ...S.levelAfter(3, 1, 0, true) }, { start: 2, misses: 0 });
  assert.deepEqual({ ...S.levelAfter(1, 1, 0, true) }, { start: 1, misses: 0 });
});

test('game keeps its own namespaced browser storage keys', () => {
  const source = readFileSync(gameFile('sequence.js'), 'utf8');
  for (const key of ['best', 'sound', 'profile', 'bee-tutor']) assert.ok(source.includes(`'dinsii.memory-sequence.${key}.v1'`), key);
});
