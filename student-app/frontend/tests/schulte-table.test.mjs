import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { GAME_LINKS, cognitiveCategories, searchGames } from '../src/features/games/cognitive-data.js';
import { SCHULTE_TABLE_GAME_URL, SCHULTE_TABLE_PATH, SCHULTE_TABLE_ROUTE } from '../src/features/games/schulte-table-page.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { headerModeFor } from '../src/shared/layouts/student-layout.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const games = new URL('../src/features/games/', import.meta.url);
const dir = new URL('schulte-table/', games);
const read = (name) => readFileSync(new URL(name, games), 'utf8');

/** SHA-256 of the QA-accepted build (QA archive, hashes/games-after.sha256). */
const APPROVED = Object.freeze({
  'index.html': '0a6f022935a888972aef268df1d4b592982e6e69003630f07142e9d97aeb972e',
  'script.js': '60701a0d352da34383c18e2a3593d8fee6db2cbc703aa0e2c58f71e63d9e29c8',
  'style.css': '2af950a6a31c3dc9b36b61f331a1a8dfe06a0e535cfef803682bd03c8faddb8f',
});

test('the game files are the QA-accepted build, byte for byte', () => {
  assert.deepEqual(readdirSync(dir).sort(), ['.gitattributes', ...Object.keys(APPROVED)].sort());
  for (const [name, hash] of Object.entries(APPROVED)) {
    assert.equal(createHash('sha256').update(readFileSync(new URL(name, dir))).digest('hex'), hash, name);
  }
  assert.match(read('schulte-table/.gitattributes'), /^\*\.html -text$[\s\S]*^\*\.js -text$[\s\S]*^\*\.css -text$/m);
  assert.ok(SCHULTE_TABLE_GAME_URL.endsWith('/src/features/games/schulte-table/index.html'));
});

test('both Schulte Table cards (Attention, Visuospatial) are playable and open the game route', () => {
  const cards = cognitiveCategories.flatMap(({ name, games: list }) => list.filter((game) => game.name === 'Schulte Table').map((game) => [name, game.status, game.link]));
  assert.deepEqual(cards, [['Attention', 'playable', SCHULTE_TABLE_ROUTE], ['Visuospatial', 'playable', SCHULTE_TABLE_ROUTE]]);
  assert.equal(GAME_LINKS['Schulte Table'], `#${SCHULTE_TABLE_PATH}`);
  assert.equal(searchGames('schulte')[0].game.link, SCHULTE_TABLE_ROUTE);
});

test('game route is a guarded student route under Cognitive, not a nav tab', () => {
  const route = resolveRoute(SCHULTE_TABLE_PATH);
  assert.equal(route.path, SCHULTE_TABLE_PATH);
  assert.equal(route.audience, 'student');
  assert.equal(route.tab, '/student/cognitive');
  assert.equal(headerModeFor(SCHULTE_TABLE_PATH), null);
  assert.ok(!studentPages.some(({ path }) => path === SCHULTE_TABLE_PATH));
  assert.equal(studentGamePages.filter(({ path }) => path === SCHULTE_TABLE_PATH).length, 1);
  const parent = { role: 'parent', setupComplete: true };
  assert.equal(guardAppRoute(SCHULTE_TABLE_PATH, { role: 'student', setupComplete: true }), null);
  assert.equal(guardAppRoute(SCHULTE_TABLE_PATH, null), guardAppRoute('/student/cognitive', null));
  assert.equal(guardAppRoute(SCHULTE_TABLE_PATH, parent), guardAppRoute('/student/cognitive', parent));
});

test('student data isolation: the frame has no access to browser storage, and the wrapper stores nothing', () => {
  const source = read('schulte-table-page.js');
  const code = source.replace(/\/\*[^]*?\*\//g, '');
  assert.match(code, /frame\.setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.ok(code.indexOf("'sandbox'") < code.indexOf('frame.src ='), 'sandboxed before the game loads');
  assert.doesNotMatch(code, /allow-same-origin|localStorage|sessionStorage|indexedDB/);
});

test('short screens hide the bottom nav while the game is open', () => {
  assert.match(read('cognitive.css'), /@media \(orientation: landscape\) and \(max-height: 500px\), \(orientation: portrait\) and \(max-height: 680px\) and \(max-width: 500px\) \{\s*\.app-shell--game:has\(\.st-page\) \.student-nav \{ display: none; \}/);
});
