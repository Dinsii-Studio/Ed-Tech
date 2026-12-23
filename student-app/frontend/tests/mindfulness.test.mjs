import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { GAME_LINKS, cognitiveCategories, searchGames } from '../src/features/games/cognitive-data.js';
import { MINDFULNESS_GAME_URL, MINDFULNESS_PATH, MINDFULNESS_ROUTE } from '../src/features/games/mindfulness-page.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { headerModeFor } from '../src/shared/layouts/student-layout.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const gameDir = new URL('../src/features/games/mindfulness/', import.meta.url);
const gameFile = (name) => new URL(name, gameDir);
const sha256 = (name) => createHash('sha256').update(readFileSync(gameFile(name))).digest('hex');

/*
 * The QA-approved standalone build after the B1 fix (B1-QA-REPORT.md,
 * source-hashes-b1.sha256 and asset-hashes-b1.sha256). The integrated copy
 * must stay byte-for-byte identical to it.
 */
const APPROVED = Object.freeze({
  'example.html': '617342db7ba2316b3cfde46e839d7dcdea839e06a11443fa1a925e2fd47ddb9e',
  'dinsii-player.js': '85ab7ae87f2f98a31ee3a714f0132db51e51b23684918469be005a7d7c9e0f83',
  'assets/birds.mp3': '1469d8a0c9705973091e9c95c484594fb44acdf4ec207cea58cbd71494ece677',
  'assets/chaina.mp3': '65a61759e01d9935238a83f0221cf16722657ea7e2bb6963474dd86d4f5d27ce',
  'assets/dinsii.jpeg': 'ca53afbd2f07dfadfac94173659b4d321d6f166f3972015d4834fa1cbc5896d5',
  'assets/drums.mp3': 'c329d33fb268fdd8c2c70316ec04a15533f3b65c4b4bc2672d5b929e418d99b4',
  'assets/fluet.mp3': '172ebed4cbdcd44b36bb2cdbce51219dfa989c0ce6ad09a4e5047a2d33898d05',
  'assets/frequency.mp3': 'a2904482dcbd1712681583d44eb6ebe4a0fbf1107037a6c86d801cb7c7e782ec',
  'assets/nature.mp3': 'b77a01d7a112ee9588a5c4f447376ab39891e1fe4c087a93743dcda6b7a97e6b',
  'assets/om.mp3': '217987da51031be9f5593861a295e9f577f5a0faa04e982f1a45c9f31300fedf',
  'assets/river.mp3': '6869a7cf42a250719e3ddb9e3b7b366458c04ab23bb071d0400442b8aaf134d3',
  'assets/sankam.mp3': 'bdb06acb18e985f3fbbe424bd9cfcc450cd81c994254cf7711ba9d23ac551508',
  'assets/space.mp3': '6c7ca50ebe778efd3178ce3daaf36e50c4796a360902f3f89c41fbab53443979',
  'assets/thambura.mp3': '173cf6d5d2acb2e2a924698418ca564c20aa4bd76ce28c899882423443d28d91',
});

test('Mindfulness card leads the Mindfulness category and links to its own student route', () => {
  const mindfulness = cognitiveCategories.find(({ name }) => name === 'Mindfulness');
  const [game] = mindfulness.games;
  assert.equal(game.name, 'Mindfulness');
  assert.equal(game.id, 'mindfulness--mindfulness');
  assert.equal(game.status, 'playable');
  assert.equal(game.link, MINDFULNESS_ROUTE);
  assert.equal(game.preview, null);
  assert.equal(GAME_LINKS.Mindfulness, `#${MINDFULNESS_PATH}`);
  assert.equal(searchGames('mindfulness')[0].game.link, MINDFULNESS_ROUTE);
  // Other categories never gain the card.
  const elsewhere = cognitiveCategories.filter(({ name }) => name !== 'Mindfulness')
    .flatMap(({ games }) => games).filter(({ name }) => name === 'Mindfulness');
  assert.equal(elsewhere.length, 0);
});

test('game route is a student route under Cognitive, not a new nav tab', () => {
  const route = resolveRoute(MINDFULNESS_PATH);
  assert.equal(route.path, MINDFULNESS_PATH);
  assert.equal(route.audience, 'student');
  assert.equal(route.tab, '/student/cognitive');
  assert.equal(typeof route.render, 'function');
  assert.equal(headerModeFor(MINDFULNESS_PATH), null);
  assert.ok(!studentPages.some(({ path }) => path === MINDFULNESS_PATH));
  assert.equal(studentGamePages.filter(({ path }) => path === MINDFULNESS_PATH).length, 1);
});

test('game route uses the same student guard as every other student page', () => {
  const student = { role: 'student', setupComplete: true };
  assert.equal(guardAppRoute(MINDFULNESS_PATH, student), null);
  assert.equal(guardAppRoute(MINDFULNESS_PATH, null), guardAppRoute('/student/cognitive', null));
  assert.equal(guardAppRoute(MINDFULNESS_PATH, { role: 'parent', setupComplete: true }), guardAppRoute('/student/cognitive', { role: 'parent', setupComplete: true }));
  assert.equal(guardAppRoute(MINDFULNESS_PATH, { role: 'student', setupComplete: false }), guardAppRoute('/student/cognitive', { role: 'student', setupComplete: false }));
});

test('integrated build is byte-for-byte the approved standalone build (SHA-256)', () => {
  assert.ok(MINDFULNESS_GAME_URL.endsWith('/src/features/games/mindfulness/example.html'));
  for (const [name, hash] of Object.entries(APPROVED)) {
    assert.ok(existsSync(gameFile(name)), `missing ${name}`);
    assert.equal(sha256(name), hash, name);
  }
  // Nothing extra was added to the approved folder (apart from the line-ending guard).
  const files = [...readdirSync(gameDir).filter((name) => name !== 'assets' && name !== '.gitattributes'),
    ...readdirSync(gameFile('assets/')).map((name) => `assets/${name}`)].sort();
  assert.deepEqual(files, Object.keys(APPROVED).sort());
});

test('the B1 loading fix is present in the integrated player', () => {
  const source = readFileSync(gameFile('dinsii-player.js'), 'utf8');
  assert.ok(source.includes("$('#play').onclick=()=>audio.paused||!scene.classList.contains('playing')?play():audio.pause();"));
});

test('every sound and image the player requests resolves next to the integrated script', () => {
  const html = readFileSync(gameFile('example.html'), 'utf8');
  assert.match(html, /<script src="\.\/dinsii-player\.js" defer><\/script>/);
  assert.match(html, /<dinsii-player><\/dinsii-player>/);
  const source = readFileSync(gameFile('dinsii-player.js'), 'utf8');
  // Assets resolve from the script URL: new URL('assets/', document.currentScript.src).
  assert.ok(source.includes("new URL('assets/',document.currentScript.src)"));
  const files = [...source.matchAll(/^ \['[a-z]+','[^']+','([a-z]+)','/gm)].map(([, file]) => file);
  assert.equal(files.length, 11);
  for (const file of files) assert.ok(existsSync(gameFile(`assets/${file}.mp3`)), `${file}.mp3`);
  assert.ok(source.includes("new URL('dinsii.jpeg',assets)"));
});

test('the frame page only wraps the player: no player script, styles or links of its own', () => {
  const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const page = code(readFileSync(new URL('../src/features/games/mindfulness-page.js', import.meta.url), 'utf8'));
  assert.ok(page.includes("el('iframe', 'ms-frame mf-frame')"));
  assert.ok(!/contentDocument|contentWindow|postMessage|srcdoc|dinsii-player\.js/.test(page));
  const css = code(readFileSync(new URL('../src/features/games/cognitive.css', import.meta.url), 'utf8'));
  assert.ok(!/dinsii-player|\.scene\b/.test(css), 'app CSS never targets the player');
});
