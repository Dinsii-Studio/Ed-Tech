import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { GAME_LINKS, cognitiveCategories } from '../src/features/games/cognitive-data.js';
import { GAME_EXIT_MESSAGE, withExitAdapter } from '../src/features/games/cognitive-game-exit.js';
import { HELD_ESCAPE, withHeldEscape } from '../src/features/games/cognitive-game-escape.js';
import { GAME_START_MESSAGE, withSizedStart } from '../src/features/games/cognitive-game-start.js';
import { frameScale } from '../src/features/games/cognitive-game-page.js';
import { COGNITIVE_GAMES } from '../src/features/games/cognitive-games.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { headerModeFor } from '../src/shared/layouts/student-layout.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const games = new URL('../src/features/games/', import.meta.url);
const folder = new URL('cognitive/', games);
const read = (name) => readFileSync(new URL(name, games), 'utf8');
const byId = (id) => COGNITIVE_GAMES.find((game) => game.id === id);

const FILES = ['index.html', 'script.js', 'style.css'];
/** SHA-256 of the QA-accepted builds, in FILES order. */
const APPROVED = Object.freeze({
  '2048': [
    '3d2d2574728a17c1da9b3a86c5abfa5291b491342dc5535e90fcbb6489d7e1f9',
    '7d013b7ef80756e0fd8f3adbbb322decdb7c19ccd6c2631e3c68ad0c346ba2c8',
    '3d46a7655e7083f599431c358e0a67834f588ba0d9dbda461c05ba09f7e08c7f',
  ],
  'alphabet-match': [
    'ee38956278cf3b37cd871b2aea02b8faf767b322915cc7fd7faeec6ca663b497',
    '7604f51b190257274dca0897cfb2029ceb48536ec954af59864c426c48e15c47',
    '9b0009147c5073c7047c4204d4bb551d167b857259d715e505991ab15968e98f',
  ],
  'arrow-swipe': [
    '236d6f106148e12726827d3436b40e8952c800635e660881b1581702c951a390',
    '08cd83e549c56ce3be2384cf6646ce8de8e2cba5de1678f2046991efbb6758fa',
    '73435a66803788b87c02bb2e35d7001675f0df6447d27c8e1f12d471611d0bc7',
  ],
  'chess': [
    'ff11b30352d4dda5c43220cc6ba3e4f80ac2eb43e3aabe2901fa9ed517fc6493',
    '6b06e908f0790eec2d529f6752b70ded7824367bf328c36234b95c4ce7dcbdf7',
    'c9dbb086314c7a81828bbb5783eb7b0a995abbed1c7caf3df735a6b8f3f153f7',
  ],
  'coloured-words': [
    '2ba9bebdf574228e4858ed717341e3f753be735c3e637ba38d39f5ceeda074be',
    '4fd47e6505f6447b97d1426717f485a9cba436423f3039ff228f9a2c84b2234b',
    'a87d05f7d8bd164b1fdbb4511100db70aba86897a88e8537319107c8c99f4e1c',
  ],
  'emoji-match': [
    '7d9bfd3f0655ceadb9063a7480c339c5e7426d92d8e09fbc6cce3801139bc2d2',
    '69f60b1fefb564cb956d05edcb719006dcbfe4f6ceee9dc357dd5134bdc6e95b',
    '2f31748be274ee265df1d819604ea594f1a32a3b01ee2becc234741fbf8be5d5',
  ],
  'nonogram': [
    '0ba0eb9d804f201effcf834c34bc1c111d2b9a432187b9f3445e1501256bc38b',
    '8ba42db612b56f42028ed7465ce03db1651e074a1bd0a19c7afd356f672d09f1',
    '7e7f20d29b2e5fd7306fdbf2a128a4774fe9a3284bc6a7e7bb0b69298938c9fb',
  ],
  'pair-of-cards': [
    'd6a31a8d26cad6eb2e6d65f68151e2333158ff5f25cf8ac7a38e18d76321893e',
    '90ff66f264ed9a44c890ee397cbe9093c35471a8e00f10d74ba2d79d40e310be',
    '53cf459054863fd405afe303c329507e48d086cfcdcd6df802632bef2d12e449',
  ],
  'pattern-rep': [
    '6e20bb4b25d99cd9a9012da31d0d3d8eb984f649043bdafa20920acb165b6298',
    '361f713058e2d6bf02b9747ffe6c785eb00faf5bf82ef349a4675fc2a2e6de55',
    'ca6236c7087b86f72118a4523bd79f25984eb2f5a45296502344777a6392a873',
  ],
  'sequence-recall': [
    '86a782d43a3eec8bcb739a68c989c6cb622564d2b940d5778d980919277da096',
    'f9ec10acaa1c5a256d5250921b8a0f9c165966a726f2f07f4280921528fd155b',
    'a5894b7d76509c72b6ae4360b08417c713e34b84a66fdeafadc21319d21875ff',
  ],
  'shopping-spree': [
    '539191323dac0a69e7dc1518c8e670244deb8891fbbb581ae54a96476b6639a4',
    '4e262cdc63a3ff3c61fab568d1fd6fb57f08d2d5492110b2017a51d632c9d194',
    '6d85c37b19363314f4a234aa533a32f6d7c0f17a0a6ffae5c3da48374c8f6dfb',
  ],
  'sliding-puzzle': [
    '354ab18e0774cd55565de9f5cb6a78cd6d3ea1491933298274660c4f900ca10f',
    '7788137b39e6a301ece49875d0558db0061f4857f6f096a6b83dc1c95486dcee',
    '97e334411a21c8501233ace98710fc76234c0ecc5e0c22d7b5c9a3476126da47',
  ],
  'sudoku': [
    '6a124603b7865bbc65c950c70c9d407888cda7c9f2234e6debf15d91f8460fcf',
    '54fddba87c33735b81c02550a3025c5eab66b00b246c28f849a34f68418601da',
    'c47e8001c4a341947e5633c9c0c2b8e44c730cfaa5c08938ba0e38e6bf7267b9',
  ],
  'tic-tac-toe': [
    '0b4af2eaacb235789f37c2c5eb8646aac825e1ebf1a374744472f4e29a7375b3',
    'b6f73570e19974f0581f12c12dfe51b0909028bdd33116d4a1673ed1e2e2e2aa',
    '35e5a654ad98495b8821cb90ed9755cf5382022c7cea3a9538e6d586f11044de',
  ],
  'tower-blocks': [
    '37dbf802a8caada967f2320460ddf3a62975bdb09d6a7efaa09ae766fd3ec0bd',
    'b0e8733175f4912317ec9ab7f131718631df1c6170b7e128673dfa7e1593163d',
    'bf639715007b753cc8f45ceb8ae24ceb6fcc4d07ab0252a8355a05288b9a2602',
  ],
  'tower-of-hanoi': [
    '4a5d42401c44909a91906d36c3a503c5d3b794636013e9de0fe3e88123ec6de6',
    '8e85c6ac64348da3e0c9c6504de584cb06992f8cbad1ec72904e26662d334aa7',
    '074717c41f905199bf4b1e4216aed575d34204facb1f071d20b7a1230e07044e',
  ],
  'trivia-quiz': [
    '8fa8fc6626003a27a732e9d95c983570c02fb79977cc931016f40e475bcda963',
    '66eaa92b3d3a080743ca5460dfc97580fcef4fda26e82276adbe18b1270f34ba',
    'c1c1bcbb7fb8bb2571400e207a40ba9be25dc72f28de03cc719a6c3660bb2f3e',
  ],
  'whack-a-mole': [
    '7b7a90e34a0288bc1c66e1ef3bdfcca60024c6c0982cde5211558b115877f2cc',
    'c964bec8ed4e046366b93a832f3707e37182c3332b40a2d4b9ee58b159960c59',
    'c25efd64e1e2f7837a49c891c1583f69dc1cc6f24626a4c628a159b77a36caae',
  ],
  'memorise-emoji': [
    'ec5fd4f21c357aae28354808b4aeb1090afbe89807a10cfd4f333785dde53748',
    '0d465b54a8409f418542e0a2ba11f3bb41840787c79c470993279b57ddbd5c60',
    '16d5401156f744db9f598687e80794ec36cbd2cbd3fb0c2e7237c2c3d10d3eea',
  ],
  'spot-the-difference': [
    'f93e0e9c2402f8b1715535a2dce835eb548ec36afe52b0f5a4d6a05b270df225',
    'cb4fbe50974a7cb405d1dde1db5e3d4ccc5630241e3116e34177915f78d48231',
    '7ccdd6f055bffbe66c8f782a91d31c7e5ff004b6093dabed0d89a581257405d4',
  ],
  'find-the-new-emoji': [
    'f8ea1a4da9c429df8882d6dccbee92ab411cd35adad92b0937f086289114653c',
    '3002a89ed33b3c8e0c40dd3e1757cef60cd95fcf949bd8b24886a43a84e95536',
    '6899bc97c1311beb809c3edfd7be3409321bf2eb36b0ff343e50f1e64e88c434',
  ],
  'zigsa-puzzle': [
    'c7329929c931d3b42cfe77433dca79423a51fc554761ca5402f3f55f5e318880',
    '38b0ffbea4a16f104a84fcaf92bd343af0e1a8fc1f6e715e8174f6e42a6030f3',
    'c639c252742ce192526488885847e70eaf1721ae1560e169ad88c34a18d728e0',
  ],
  'picture-memory': [
    '220b3b969a2f2c06e61a50f26757fdf8e12b05459563cfd70f44965dcdab67d8',
    '6d70b2221f72f8ad3062af0c08aa67828778cf8768a4cc37e968c136186bccf9',
    'a69d003a2de235c36a68ee328c76d62ff847c5427446f331595793e630f763e7',
  ],
  'cube-rush': [
    '102b9994dafe59f28f4deb97b801850a2ba3ad07bbcf741f8ef4d3a105da8c8f',
    'bfa50cc8412fcc9cc284738b431a22d5c9f7529b1728d9e1bf167fab7c35d1d1',
    '41c24d9f2869c39b327cbf52018de509510fe8599a3326ea846acc27392d0a89',
  ],
  'tetris': [
    'ab167614403416439918ab8f0363a6119723cded2d477dae3528765a92bec485',
    '3dc580ce97f4b40c57a2fcfcf4ce2d6e8bfd7c53c905e0d36d19af46abc8bfea',
    'a38e58cc8adf662c5e87fa97b184fce1fbc46594f90b563435bebafcd104b9fd',
  ],
});
/** Licence texts for embedded fonts and pictures whose game files do not include them. */
const NOTICES = ['emoji-match', 'pair-of-cards', 'shopping-spree', 'tower-of-hanoi', 'trivia-quiz'];

test('every game folder holds exactly the QA-accepted files, byte for byte', () => {
  assert.deepEqual(COGNITIVE_GAMES.map(({ id }) => id).sort(), Object.keys(APPROVED).sort());
  assert.deepEqual(readdirSync(folder).sort(), ['.gitattributes', ...Object.keys(APPROVED)].sort());
  for (const [id, hashes] of Object.entries(APPROVED)) {
    const expected = NOTICES.includes(id) ? [...FILES, 'NOTICE.txt'] : FILES;
    assert.deepEqual(readdirSync(new URL(`${id}/`, folder)).sort(), [...expected].sort(), id);
    FILES.forEach((name, index) => {
      const hash = createHash('sha256').update(readFileSync(new URL(`${id}/${name}`, folder))).digest('hex');
      assert.equal(hash, hashes[index], `${id}/${name}`);
    });
  }
  assert.match(read('cognitive/.gitattributes'), /^\*\.html -text$[\s\S]*^\*\.js -text$[\s\S]*^\*\.css -text$/m);
});

/**
 * Publishing gate. The repository is public, so a game's files may be in it
 * only once permission to publish them is on record. Each value starts as null
 * and becomes { date: 'YYYY-MM-DD', reference: 'where the written record is kept' }
 * when someone has seen that record. Keep personal names and the document
 * itself out of this file. Never fill in a value just to make the test pass:
 * remove the game instead.
 */
const PUBLISHING_RECORDS = Object.freeze({
  'find-the-new-emoji': { 'game code': null, 'five sounds': null },
  'zigsa-puzzle': { 'game code': null, 'three pictures': null },
  'picture-memory': { 'game code': null, '51 photos: source and licence': null, '51 photos: consent of the people shown, or proof they are generated': null },
  'cube-rush': { 'game code': null, 'coloured-cube look': null },
  tetris: { 'game code': null, 'name and look': null },
});

test('publishing gate: every restricted game in the repository has its permissions on record', () => {
  const missing = Object.entries(PUBLISHING_RECORDS)
    .filter(([id]) => existsSync(new URL(`${id}/`, folder)))
    .flatMap(([id, items]) => Object.entries(items)
      .filter(([, record]) => !/^\d{4}-\d{2}-\d{2}$/.test(record?.date ?? '') || !record.reference?.trim())
      .map(([item]) => `${id}: ${item}`));
  assert.deepEqual(missing, [], 'Do not push or publish: permission is not on record');
});

test('each game is a guarded student route under Cognitive with its own page, not a nav tab', () => {
  const student = { role: 'student', setupComplete: true };
  const parent = { role: 'parent', setupComplete: true };
  for (const { id, name, path, route, url } of COGNITIVE_GAMES) {
    assert.equal(path, `/student/cognitive/${id}`);
    assert.equal(route, `#${path}`);
    assert.ok(url.endsWith(`/src/features/games/cognitive/${id}/index.html`));
    const resolved = resolveRoute(path);
    assert.deepEqual([resolved.path, resolved.label, resolved.audience, resolved.tab], [path, name, 'student', '/student/cognitive']);
    assert.equal(studentGamePages.filter((page) => page.path === path).length, 1, id);
    assert.ok(!studentPages.some((page) => page.path === path), id);
    assert.equal(headerModeFor(path), null, id);
    assert.equal(guardAppRoute(path, student), null, id);
    assert.equal(guardAppRoute(path, null), guardAppRoute('/student/cognitive', null), id);
    assert.equal(guardAppRoute(path, parent), guardAppRoute('/student/cognitive', parent), id);
  }
});

test('every shared-page game has a catalogue card, and every playable card opens an existing page', () => {
  const cards = cognitiveCategories.flatMap((category) => category.games);
  for (const { id, route } of COGNITIVE_GAMES) assert.ok(cards.some(({ link }) => link === route), id);
  for (const [name, link] of Object.entries(GAME_LINKS)) {
    assert.ok(cards.some((card) => card.name === name), `${name} has a card`);
    assert.equal(resolveRoute(link.slice(1)).path, link.slice(1), `${name} has a route`);
  }
  const names = Object.keys(GAME_LINKS);
  assert.equal(new Set(names.map((name) => GAME_LINKS[name])).size, names.length, 'no two card names open the same game');
  for (const category of cognitiveCategories) {
    assert.equal(new Set(category.games.map(({ name }) => name)).size, category.games.length, `${category.name} has no duplicate card`);
  }
});

test('Memory Sequence stays the version already in the app; the inventory duplicate is not added', () => {
  assert.ok(!existsSync(new URL('memory-sequence/', folder)));
  assert.ok(!COGNITIVE_GAMES.some(({ id }) => id === 'memory-sequence'));
  assert.equal(GAME_LINKS['Memory sequence'], '#/student/cognitive/memory-sequence');
});

test('card wording matches the playable games', () => {
  const card = (name) => cognitiveCategories.flatMap((category) => category.games).filter((game) => game.name === name);
  assert.equal(card('Wake a Mole').length, 0);
  assert.equal(card('Whack-a-Mole').length, 2);
  assert.equal(card('Alphabet pair matching')[0].description, 'Flip the cards and match the pairs of letters.');
  assert.ok(card('Number sequence recall').every(({ description }) => description === 'Remember where the numbers are, then tap them in order.'));
  for (const [name, count, id] of [['Cube Challenge', 2, 'cube-rush'], ['Tetris', 1, 'tetris'], ['Jigsaw Puzzle', 1, 'zigsa-puzzle'],
    ['Memorize pictures', 2, 'picture-memory'], ['Memorise Emoji', 1, 'memorise-emoji'], ['Find the New Emoji', 1, 'find-the-new-emoji'],
    ['Spot the Difference', 1, 'spot-the-difference']]) {
    assert.equal(card(name).length, count, name);
    assert.ok(card(name).every(({ link }) => link === `#/student/cognitive/${id}`), name);
  }
  assert.ok(card('Memorize pictures').every(({ description }) => description === 'Study the faces, then put each one back in its place.'));
  const shown = cognitiveCategories.flatMap(({ games: list }) => list.map(({ name, description }) => `${name} ${description}`)).join(' ');
  assert.doesNotMatch(shown, /rubik/i);
  assert.ok(card('I went to the market').every(({ description }) => description === 'Remember the shopping list, then find everything on it.'));
});

test('student data isolation: frames have no access to browser storage, and the page stores nothing', () => {
  const code = read('cognitive-game-page.js').replace(/\/\*[^]*?\*\//g, '');
  assert.match(code, /frame\.setAttribute\('sandbox', \['allow-scripts', game\.sandbox\]\.filter\(Boolean\)\.join\(' '\)\)/);
  assert.ok(code.indexOf("'sandbox'") < code.indexOf('frame.src =') && code.indexOf("'sandbox'") < code.indexOf('frame.srcdoc ='), 'sandboxed before the game loads');
  for (const source of [code, read('cognitive-game-exit.js'), read('cognitive-game-escape.js'), read('cognitive-game-start.js')]) assert.doesNotMatch(source, /allow-same-origin|localStorage|sessionStorage|indexedDB/);
});

test('a frame gets an extra permission only when its game needs it', () => {
  // Without allow-forms, "Save settings" silently does nothing; without allow-modals, alert() does.
  for (const { id, sandbox } of COGNITIVE_GAMES) {
    const source = read(`cognitive/${id}/index.html`) + read(`cognitive/${id}/script.js`);
    const needs = /<form\b/.test(source) ? 'allow-forms' : /\balert\(/.test(source) ? 'allow-modals' : null;
    assert.equal(sandbox, needs, id);
  }
});

test('the exit adapter covers every game that has its own way out, and leaves the game HTML otherwise unchanged', () => {
  const leaves = COGNITIVE_GAMES.filter(({ id }) => /games\.php|history\.back/.test(read(`cognitive/${id}/index.html`) + read(`cognitive/${id}/script.js`)));
  // Tower Blocks hides its own Back button whenever it runs inside a frame.
  assert.match(read('cognitive/tower-blocks/script.js'), /\$\('back'\)\.hidden=!home\|\|location\.protocol==='file:'\|\|window\.top!==window\.self/);
  assert.deepEqual(leaves.map(({ id }) => id).filter((id) => id !== 'tower-blocks').sort(),
    COGNITIVE_GAMES.filter(({ exit }) => exit).map(({ id }) => id).sort());

  for (const game of COGNITIVE_GAMES.filter(({ exit }) => exit)) {
    const html = read(`cognitive/${game.id}/index.html`);
    const adapted = withExitAdapter(html, 'https://app.example/g/index.html', game.exit);
    const restored = adapted.replace(/<script>\{const leave=[^]*?\}<\/script>(?=<script src=)/, '')
      .replace('https://app.example/g/style.css', 'style.css').replace('https://app.example/g/script.js', 'script.js');
    assert.equal(restored, html, game.id);
  }
  assert.throws(() => withExitAdapter('<html></html>', 'https://app.example/g/index.html', 'link'));
  assert.throws(() => withExitAdapter(read('cognitive/whack-a-mole/index.html'), 'https://app.example/g/index.html', 'unknown'));
});

test('Picture Memory starts only once its frame has a size, and its HTML is otherwise unchanged', () => {
  assert.deepEqual(COGNITIVE_GAMES.filter(({ sizedStart }) => sizedStart).map(({ id }) => id), ['picture-memory']);
  assert.ok(COGNITIVE_GAMES.every(({ exit, sizedStart }) => !(exit && sizedStart)));
  // The reason for the guard: the game divides by the frame's width as it starts.
  assert.match(read('cognitive/picture-memory/script.js'), /w\*innerHeight\/innerWidth/);

  const html = read('cognitive/picture-memory/index.html');
  const guarded = withSizedStart(html, 'https://app.example/g/index.html');
  const [guard, code] = guarded.match(/<link rel="preload" as="script" href="https:\/\/app\.example\/g\/script\.js"><script>(\{[^]*?start\(\)\})<\/script>/);
  assert.equal(guarded.replace(guard, '<script src="script.js"></script>').replace('https://app.example/g/style.css', 'style.css'), html);

  const run = () => {
    const added = [];
    const waiting = [];
    const sent = [];
    const context = vm.createContext({
      innerWidth: 0,
      innerHeight: 0,
      addEventListener() {},
      parent: { postMessage: (message) => sent.push(message) },
      setTimeout: (callback, _delay, ...args) => waiting.push(() => callback(...args)),
      document: { createElement: () => ({ remove() {} }), body: { append: (script) => added.push(script) } },
    });
    vm.runInContext(code, context);
    return { added, waiting, sent, context };
  };
  const { added, waiting, sent, context } = run();
  context.innerWidth = 300;
  waiting.shift()();
  assert.deepEqual([added.length, waiting.length], [0, 1], 'still waiting for a height');
  context.innerHeight = 500;
  waiting.shift()();
  assert.deepEqual([added.map(({ src }) => src), waiting.length], [['https://app.example/g/script.js'], 0], 'the game starts once');
  added[0].onerror();
  waiting.shift()();
  assert.deepEqual([added.length, sent.length], [2, 0], 'one more try after a failed request');
  added[1].onload();
  assert.equal(JSON.stringify(sent), JSON.stringify([{ type: GAME_START_MESSAGE, started: true }]));

  const failed = run();
  Object.assign(failed.context, { innerWidth: 300, innerHeight: 500 });
  failed.waiting.shift()();
  failed.added[0].onerror();
  failed.waiting.shift()();
  failed.added[1].onerror();
  assert.equal(failed.waiting.length, 0, 'no endless retries');
  assert.equal(JSON.stringify(failed.sent), JSON.stringify([{ type: GAME_START_MESSAGE, started: false }]));
  assert.throws(() => withSizedStart('<html></html>', 'https://app.example/g/index.html'));
});

/** Runs a game's adapter script alone, with just enough browser around it. */
function runAdapter(id, globals = {}) {
  const sent = [];
  const listeners = [];
  const context = vm.createContext({
    parent: { postMessage: (message) => sent.push(message.type) },
    history: { length: 1, back: () => sent.push('real history.back') },
    addEventListener: (type, listener, capture) => listeners.push([type, listener, capture]),
    ...globals,
  });
  const html = withExitAdapter(read(`cognitive/${id}/index.html`), 'https://app.example/g/index.html', byId(id).exit);
  vm.runInContext(html.match(/<script>(\{const leave=[^]*?\})<\/script>/)[1], context);
  const click = (onBack) => {
    let stopped = false;
    const event = { target: { closest: (selector) => (onBack && selector === '#back' ? {} : null) }, preventDefault() {}, stopImmediatePropagation() { stopped = true; } };
    for (const [, listener] of listeners) listener(event);
    return stopped;
  };
  return { sent, click, context, listeners };
}

test('exit adapter: Alphabet Match and Find the New Emoji leave through the app, not the browser history', () => {
  for (const id of ['alphabet-match', 'find-the-new-emoji']) {
    const { sent, context } = runAdapter(id);
    assert.equal(context.history.length, 2, id);
    context.history.back();
    assert.deepEqual(sent, [GAME_EXIT_MESSAGE], id);
  }
});

test('exit adapter: Coloured Words Back link leaves through the app; other clicks are untouched', () => {
  const { sent, click, listeners } = runAdapter('coloured-words');
  assert.deepEqual(listeners.map(([type, , capture]) => [type, capture]), [['click', true]]);
  assert.equal(click(false), false);
  assert.deepEqual(sent, []);
  assert.equal(click(true), true);
  assert.deepEqual(sent, [GAME_EXIT_MESSAGE]);
});

test('exit adapter: Whack-a-Mole Back still belongs to the game during a round', () => {
  for (const state of ['playing', 'ready']) {
    const { sent, click } = runAdapter('whack-a-mole', { state });
    assert.equal(click(true), false, state);
    assert.deepEqual(sent, [], state);
  }
  const { sent, click } = runAdapter('whack-a-mole', { state: 'idle' });
  assert.equal(click(true), true);
  assert.deepEqual(sent, [GAME_EXIT_MESSAGE]);
});

test('Whack-a-Mole is scaled to its portrait layout on very small phones only', () => {
  assert.match(read('cognitive/whack-a-mole/style.css'), /@media\s*\(max-height:\s*540px\)/);
  const mole = byId('whack-a-mole');
  assert.equal(frameScale(mole, 302, 516), 516 / 542);
  assert.equal(frameScale(mole, 342, 590), 1);
  assert.equal(frameScale(mole, 826, 344), 1, 'landscape keeps the landscape layout');
  assert.deepEqual(COGNITIVE_GAMES.filter((game) => frameScale(game, 302, 516) !== 1).map(({ id }) => id), ['whack-a-mole']);
});

test('Memorise Emoji is scaled on narrow landscape phones only, so its Play button fits', () => {
  const css = read('cognitive/memorise-emoji/style.css');
  assert.match(css, /#start\{[^}]*width:min\(80vw,340px\)/);
  assert.match(css, /@media\(max-height:480px\) and \(orientation:landscape\)\{#home\{grid-template-columns:40% 60%/);
  const memorise = byId('memorise-emoji');
  assert.equal(frameScale(memorise, 550, 262), 550 / 590);
  assert.equal(frameScale(memorise, 590, 258), 1);
  assert.equal(frameScale(memorise, 320, 500), 1, 'portrait is not scaled');
});

test('games that fit a 320 px high phone on their own also fit below the app bar', () => {
  assert.equal(frameScale(byId('zigsa-puzzle'), 550, 262), 262 / 320);
  assert.equal(frameScale(byId('cube-rush'), 550, 262), 262 / 300);
  assert.equal(frameScale(byId('tetris'), 550, 262), 262 / 300);
  assert.equal(frameScale(byId('zigsa-puzzle'), 648, 320), 1);
  assert.equal(frameScale(byId('zigsa-puzzle'), 302, 262 + 250), 1, 'portrait is not scaled');
  assert.deepEqual(COGNITIVE_GAMES.filter((game) => frameScale(game, 550, 262) !== 1).map(({ id }) => id).sort(),
    ['cube-rush', 'memorise-emoji', 'tetris', 'zigsa-puzzle']);
});

test('Escape guard: only the repeats of a held key are dropped, and the game HTML is otherwise unchanged', () => {
  const guarded = COGNITIVE_GAMES.filter(({ heldEscape }) => heldEscape);
  assert.deepEqual(guarded.map(({ id }) => id).sort(), ['cube-rush', 'memorise-emoji', 'tetris']);
  assert.ok(guarded.every(({ exit, sizedStart }) => !exit && !sizedStart));
  for (const { id } of guarded) {
    const html = read(`cognitive/${id}/index.html`);
    const adapted = withHeldEscape(html, 'https://app.example/g/index.html');
    assert.equal(adapted.replace(`<script>{${HELD_ESCAPE}}</script>`, '')
      .replace('https://app.example/g/style.css', 'style.css').replace('https://app.example/g/script.js', 'script.js'), html, id);
  }
  assert.ok(withSizedStart(read('cognitive/picture-memory/index.html'), 'https://app.example/g/index.html').includes(HELD_ESCAPE));
  assert.throws(() => withHeldEscape('<html></html>', 'https://app.example/g/index.html'));

  let listener;
  vm.runInContext(HELD_ESCAPE, vm.createContext({ addEventListener: (type, callback, capture) => { assert.deepEqual([type, capture], ['keydown', true]); listener = callback; } }));
  const press = (key, repeat) => {
    const calls = [];
    listener({ key, repeat, preventDefault: () => calls.push('prevented'), stopImmediatePropagation: () => calls.push('stopped') });
    return calls.length;
  };
  assert.deepEqual([press('Escape', false), press('Escape', true), press('ArrowLeft', true)], [0, 2, 0]);
});

test('short screens hide the bottom nav while a game is open', () => {
  assert.match(read('cognitive.css'), /@media \(orientation: landscape\) and \(max-height: 500px\), \(orientation: portrait\) and \(max-height: 680px\) and \(max-width: 500px\) \{\s*\.app-shell--game:has\(\.cx-page\) \.student-nav \{ display: none; \}/);
});
