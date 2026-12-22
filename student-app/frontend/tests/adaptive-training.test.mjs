import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { GAME_ART, GAME_LINKS, cognitiveCategories, searchGames } from '../src/features/games/cognitive-data.js';
import {
  ADAPTIVE_TRAINING_FRAME_THEME_URL,
  ADAPTIVE_TRAINING_GAME_URL,
  ADAPTIVE_TRAINING_PATH,
  ADAPTIVE_TRAINING_ROUTE,
  ADAPTIVE_TRAINING_THEME_URL,
  APP_FONTS_URL,
  applyGameTheme,
  withFrameTheme,
} from '../src/features/games/adaptive-training-page.js';
import { MEMORY_SEQUENCE_PATH } from '../src/features/games/memory-sequence-page.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const gameDir = new URL('../src/features/games/adaptive-training/', import.meta.url);
const gameFile = (name) => new URL(name, gameDir);
const read = (name) => readFileSync(gameFile(name), 'utf8');
const sha256 = (name) => createHash('sha256').update(readFileSync(gameFile(name))).digest('hex');

/** SHA-256 of the QA-approved standalone source ("DINSII-Adaptive-Source (1)"). */
const APPROVED = Object.freeze({
  'DINSII-Shape-Studio.html': 'ec2cee00ac5045bf4c4dfa6a899b2ba0eab4b1c31d305b4ed3f8966c0877e019',
  'adaptive-engine.js': '2c0d82e6550bea657ea192201cad55d6e31f3707e3c72983d88b60b03a5b3d22',
  'adaptive-tests.cjs': '3816e26cadc55af7be2a970481ccfe2c7ca51521ce101f6cdb7a583b0b7d191b',
  'bee-coach.js': '091bb066b5ae7ce7b4815b64898f664d439d78a27510ac31cdc990b57df4bbc8',
  'dinsii-logo.webp': '249da5426704eb5dcbab314528dc65c5d7e2e215572b27a7da9d56db629c7595',
  'guided-practice.js': '28ca597bb31b601c7cf6a7d9f7ba28abc8b7ba0fd36821000e73af342f2124ef',
  'student-progress.js': '010c087e159841d1ecfafdafd600c52912acd077b121539440ab6a5ee945dba3',
  'tutor-tour.js': 'e249aec01403e4972ea4abf19a5f758ec6e381e63bdeba491bfaafdea86d520b',
});

/** The gameplay document template (FRAME) exactly as the game defines it. */
function gameplayTemplate() {
  const line = read('DINSII-Shape-Studio.html').split('\n').find((l) => l.startsWith('const FRAME='));
  return Function(`${line.replace('.replace("BRANDICON",brandIcon);', ';')} return FRAME;`)();
}

test('Adaptive Training tile is playable in Memory and links to its own student route', () => {
  const memory = cognitiveCategories.find(({ name }) => name === 'Memory');
  const names = memory.games.map(({ name }) => name);
  const game = memory.games.find(({ name }) => name === 'Adaptive Training');
  assert.equal(names.indexOf('Adaptive Training'), names.indexOf('Memory sequence') + 1);
  assert.equal(game.id, 'memory--adaptive-training');
  assert.equal(game.status, 'playable');
  assert.equal(game.link, ADAPTIVE_TRAINING_ROUTE);
  assert.equal(GAME_LINKS['Adaptive Training'], `#${ADAPTIVE_TRAINING_PATH}`);
  assert.ok(GAME_ART[game.art]?.startsWith('<svg'));
  assert.ok(game.description.length > 10);
  assert.equal(searchGames('adaptive')[0].game.link, ADAPTIVE_TRAINING_ROUTE);
  // The prototype Dual N-back card is retired: Adaptive Training is the N-back game.
  assert.ok(!cognitiveCategories.some(({ games }) => games.some(({ name }) => name === 'Dual N-back')));
  // Exactly one card: the game is not duplicated into other categories.
  assert.equal(cognitiveCategories.flatMap(({ games }) => games).filter(({ name }) => name === 'Adaptive Training').length, 1);
});

test('game route is a student route under Cognitive, alongside Memory Sequence', () => {
  const route = resolveRoute(ADAPTIVE_TRAINING_PATH);
  assert.equal(route.path, ADAPTIVE_TRAINING_PATH);
  assert.equal(route.audience, 'student');
  assert.equal(route.tab, '/student/cognitive');
  assert.equal(typeof route.render, 'function');
  assert.ok(!studentPages.some(({ path }) => path === ADAPTIVE_TRAINING_PATH));
  assert.deepEqual(studentGamePages.map(({ path }) => path).slice(0, 2), [MEMORY_SEQUENCE_PATH, ADAPTIVE_TRAINING_PATH]);
});

test('game route uses the same student guard as every other student page', () => {
  assert.equal(guardAppRoute(ADAPTIVE_TRAINING_PATH, { role: 'student', setupComplete: true }), null);
  for (const session of [null, { role: 'parent', setupComplete: true }, { role: 'student', setupComplete: false }]) {
    assert.equal(guardAppRoute(ADAPTIVE_TRAINING_PATH, session), guardAppRoute('/student/cognitive', session));
  }
});

test('integrated game files are byte-for-byte the approved standalone source', () => {
  assert.ok(ADAPTIVE_TRAINING_GAME_URL.endsWith('/src/features/games/adaptive-training/DINSII-Shape-Studio.html'));
  for (const [name, hash] of Object.entries(APPROVED)) assert.equal(sha256(name), hash, name);
  // Optional live comparison with the original folder when it is available.
  const source = process.env.DINSII_ADAPTIVE_SOURCE;
  if (source && existsSync(source)) {
    for (const name of Object.keys(APPROVED)) {
      assert.ok(readFileSync(gameFile(name)).equals(readFileSync(`${source}/${name}`)), `${name} differs from ${source}`);
    }
  }
});

test('the game page runs the inlined engine and Bee coach that match their source files', () => {
  const html = read('DINSII-Shape-Studio.html');
  const inlinedEngine = html.split('<script id="adaptive-engine">')[1].split('</script>')[0];
  assert.equal(inlinedEngine.trim(), read('adaptive-engine.js').trim());
  assert.ok(html.includes(read('bee-coach.js').trim()));
});

test('standalone adaptive tests pass against the integrated copy', () => {
  const output = execFileSync(process.execPath, ['adaptive-tests.cjs'], { cwd: fileURLToPath(gameDir), encoding: 'utf8' });
  assert.match(output, /100 levels, 10,000 sequences/);
  assert.match(output.trim(), /PASS$/);
});

test('every asset the game and its theme reference is present', () => {
  for (const url of [ADAPTIVE_TRAINING_THEME_URL, ADAPTIVE_TRAINING_FRAME_THEME_URL]) assert.ok(existsSync(new URL(url)), url);
  const html = read('DINSII-Shape-Studio.html');
  // The game is self-contained: every src/href is inline data, a fragment or absent.
  const external = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, ref]) => ref).filter((ref) => !/^(data:|#|\$\{)/.test(ref));
  assert.deepEqual(external, []);
  const theme = read('dinsii-theme.css');
  const refs = [...theme.matchAll(/url\('([^'h][^']*)'\)/g)].map(([, ref]) => ref);
  assert.deepEqual([...new Set(refs)], ['dinsii-shape-art.svg']);
  for (const ref of refs) assert.ok(existsSync(gameFile(ref)), ref);
  assert.match(read('dinsii-shape-art.svg'), /<svg[^>]+viewBox="0 0 760 340"/);
});

test('gameplay theme is inlined before the game header and never blocks the round script', () => {
  const css = read('dinsii-theme-frame.css');
  assert.ok(!/@import|url\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'frame theme must not load anything');
  const original = gameplayTemplate().replace('=CONFIG', '={"mode":"Dual","n":1}');
  const themed = withFrameTheme(original, css);
  const style = `<style id="dinsii-student-theme">${css}</style>`;
  const font = `<link rel="stylesheet" href="${APP_FONTS_URL}">`;
  assert.ok(themed.indexOf(style) < themed.indexOf('<header>'));
  assert.ok(themed.lastIndexOf('</style>', themed.indexOf(style)) > 0, 'after the game\'s own styles');
  assert.ok(themed.endsWith(font) && themed.indexOf(font) > themed.lastIndexOf('</script>'));
  // Removing the two additions gives back the game's document exactly.
  assert.equal(themed.replace(style, '').replace(font, ''), original);
  assert.equal(withFrameTheme(themed, css), themed, 'idempotent');
  assert.equal(withFrameTheme('<p>no header</p>', css), '<p>no header</p>');
  assert.equal(withFrameTheme(original, ''), original);
});

test('theme adapter only adds styles and only rewrites the gameplay frame srcdoc', () => {
  const written = new Map();
  class FakeFrame { constructor(id) { this.id = id; } }
  Object.defineProperty(FakeFrame.prototype, 'srcdoc', {
    configurable: true,
    enumerable: true,
    get() { return written.get(this); },
    set(value) { written.set(this, value); },
  });
  const appended = [];
  const doc = {
    head: { append: (node) => appended.push(node) },
    getElementById: (id) => appended.find((node) => node.id === id) ?? null,
    createElement: (tag) => ({ tag }),
  };
  const win = { document: doc, HTMLIFrameElement: FakeFrame };
  const themes = { page: 'body{color:navy}', frame: '.card{color:navy}' };
  assert.equal(applyGameTheme(win, themes), true);
  applyGameTheme(win, themes); // a reload of the same window must not double-wrap
  assert.equal(appended.length, 1);
  assert.deepEqual({ ...appended[0] }, { tag: 'style', id: 'dinsii-student-theme', textContent: 'body{color:navy}' });

  const training = new FakeFrame('training');
  const other = new FakeFrame('other');
  training.srcdoc = '<style></style><header></header><script>x</script>';
  other.srcdoc = '<header></header>';
  assert.ok(training.srcdoc.includes('<style id="dinsii-student-theme">.card{color:navy}</style><header>'));
  assert.equal(training.srcdoc.match(/dinsii-student-theme/g).length, 1);
  assert.equal(other.srcdoc, '<header></header>');
  assert.equal(applyGameTheme(null, themes), false);
});

test('game progress stays in its own namespaced browser storage', () => {
  const html = read('DINSII-Shape-Studio.html');
  const keys = new Set([...html.matchAll(/["'](dinsii\.[a-z0-9.-]+)/g)].map(([, key]) => key));
  assert.deepEqual([...keys].sort(), ['dinsii.design-studio.demo-sessions.v2', 'dinsii.studio.', 'dinsii.studio.learner.', 'dinsii.studio.solo']);
  // None of the Student App's own keys share these prefixes.
  for (const key of ['dinsii.mock.session', 'dinsii.mock.student-accounts', 'dinsii.memory-sequence.best.v1']) {
    assert.ok(![...keys].some((prefix) => key.startsWith(prefix)), key);
  }
});
