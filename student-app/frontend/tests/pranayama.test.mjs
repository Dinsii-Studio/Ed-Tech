import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { GAME_LINKS, cognitiveCategories, searchGames, totalGames } from '../src/features/games/cognitive-data.js';
import {
  BREATHING_CATEGORY, PRANAYAMA_EXERCISES, SAFETY_NOTICE, guardExerciseWindow, isExerciseDocument, keepExerciseFocus, pranayamaExercise,
} from '../src/features/games/pranayama-page.js';
import { resolveRoute, studentGamePages, studentPages } from '../src/app/routes.js';
import { headerModeFor } from '../src/shared/layouts/student-layout.js';
import { guardAppRoute } from '../src/services/auth/mock-session.js';

const dir = new URL('../src/features/games/pranayama/', import.meta.url);
const sha256 = (name) => createHash('sha256').update(readFileSync(new URL(name, dir))).digest('hex');

/*
 * The QA-verified standalone build after Phase 2 (phase2-fixes/hashes-after.sha256).
 * Files listed in INTEGRATION_EDITS were changed for release (approved D6: B8,
 * S3; Stage 3, approved Option C: compact and landscape layouts, which replace
 * the Stage 2 B5 sticky controls), only in these Student App copies; every other file must stay
 * byte-for-byte identical to the verified source.
 */
const VERIFIED = Object.freeze({
  '4-7-8/index.html': '89307e2217598b9dd9aa31aa18cdbd26c5a61c8a2ad0907a5920fe75f65643c5',
  '4-7-8/script.js': 'abf69d8a694c9732e0206b6e4633180396e923b9e198e470f47b3adaf60ce0a9',
  '4-7-8/style.css': 'f75058529b6f300c9b9ba00547df3516bdf489a5f351dabf0e5d7041ede4eb5d',
  'belly/index.css': '7efd9456542b3159705bf65bf782d07b0902dee6c9e8f829af33f84f268bdc1b',
  'belly/index.html': 'c71962a10333b8c5dec4bf8d756ba3712ef29bebb826129138cc1de61f0e85b5',
  'belly/index.js': '08a34e57d91e19dd57d9160a38dea1d4d83f77067f991a80b9642719e5855494',
  'box/index.html': 'b0f755ceadc4c1aaf62491cf11e3f074afe3210128d0af86c3ac698a4ac42cfe',
  'box/script.js': 'e31e6b18fbb3411b364db5ab97598b40c2a6adf0b7a5e7a906c928f49612c86c',
  'box/style.css': 'bbfd2e8499095d848af1b81767f4a42f2e577c7c5dd88ddc5e67e49e602725e7',
  'deep/index.html': '06891e2aadcdd6aca2f69ff1ff59de11fb9e91e820c88388e0938c864f988f4d',
  'deep/script.js': '278ca58041c6d4a4556a8abdb35de4aaed857d15269052504fdb1146dc816fc0',
  'deep/style.css': 'b66704a515f428992d01c74cf00ed5a08ea9dccc2b9a33bc2c9751b4b8238798',
  'lip/index.css': '7ec0aba1c4d5ce039903d7941fc03bf26a61a56b7cf5c260565fc2ddec6e60ae',
  'lip/index.html': '4b24dc6611ee765dd2a9b9dc32448a6bf247d2d7ea6c480fea86271903d827ad',
  'lip/index.js': '40382fafedc4a44214d882a7cc4559b6a05f545b8a52ad3139319a56ebc79bb9',
  'gentle/index.html': 'd1e1d9776b16a584e3dabea09f31f8409a1582478652605bc3fe5c1361c4d7b0',
});

/** Release edits in the Student App copies: file → [why, SHA-256 after the edit]. */
const INTEGRATION_EDITS = Object.freeze({
  '4-7-8/script.js': ['S3: live cue "Hold" → "Hold gently"; Stage 4 D-S4-03: Back resets a session', '2fe057899e04189abe8d8d465cb0b26f78221199e0b95489ce65f21b51675d97'],
  '4-7-8/style.css': ['Stage 3 compact and landscape layout; B8 "Skip the hold" tap area; Stage 4 D-S4-04 width guard and short-frame minimum height', '0f759a643568e8c3c3d0454d48207556b7c1c9c7c41a686887b65504d40a2f43'],
  'belly/index.css': ['Stage 3 compact and landscape layout', '500f5d7e7cd95d0b5a3ce04a7572288dd78180c5035f5e55c3511f3e167cd9f0'],
  'belly/index.html': ['Stage 4 final corrections: exercise title "Belly Bee Breathing"', 'd3e9775609fb263c1b718ea517a84688e52df3cb0c6c94c3dc40aaa2fbd3eafb'],
  'belly/index.js': ['Stage 4 final corrections: idle title "Belly Bee Breathing"', '97a800099d47a9417d204f151206fd3590300db54a619f41d2c856a232a70e67'],
  'box/style.css': ['Stage 3 compact and landscape layout; Stage 4 D-S4-02 width guard, D-S4-05 Reset button fit', '074447e9380cc92e0ffa6f7929b0a02a60183923a9834679405a840c3c4f3979'],
  'deep/script.js': ['Stage 4 D-S4-03: Back resets a session', 'c9391b5abb37b3e3e2abf4b0300e28e8e14df4b4f82583fcca72b0976a084e3d'],
  'deep/style.css': ['Stage 3 compact and landscape layout; B8 minute and −/+ tap areas; Stage 4 D-S4-01 compact steppers, D-S4-02 width guard', '83c00c8138472c39d3346641f7c7e2dd92e3cba9b4144609fe8de02cd1e6271d'],
  'lip/index.css': ['Stage 3 compact and landscape layout', '3edc4dc47de2f44e4eed770c0d69dcdd20b55b12e81c8c063eca4eb09c9889cc'],
  'gentle/index.html': ['Stage 3 compact and landscape layout (inline stylesheet); Stage 4 D-S4-02 width guard, D-S4-03 Back resets a session', 'f75621d9b4746456e31f3b59c09b31e59a80ecb9fcb8c0ac9a348c81127d7897'],
});

/*
 * Stage 4 corrective pass (approved D-S4-03): the one script change per file
 * that makes Back reset an active session (as Belly, Box and Pursed-Lip already
 * did) before the exercise's existing exit path. Each pair is [edited, verified].
 */
const D_S4_03 = 'Stage 4 corrective pass (approved D-S4-03): during a session Back resets it, as the Reset button does; only Back from the idle screen leaves.';
const BACK_EDITS = Object.freeze({
  '4-7-8/script.js': [
    `back.onclick=e=>{\r\n e.preventDefault();\r\n // ${D_S4_03}\r\n if(state!=='ready'){reset();return}\r\n pause();\r\n`,
    'back.onclick=e=>{\r\n pause();\r\n e.preventDefault();\r\n'],
  'deep/script.js': [
    `$('back').onclick=()=>{\n // ${D_S4_03}\n if(started||done){clearSession();return}\n pause();\n`,
    "$('back').onclick=()=>{\n pause();\n"],
  'gentle/index.html': [
    `$('back').onclick=()=>{/* ${D_S4_03} */if(mode!=='idle'){$('reset').onclick();return}pause();`,
    "$('back').onclick=()=>{pause();"],
});

/*
 * Stage 4 final corrections (approved): the exercise heading matches the
 * catalogue name. file → number of "Belly Breathing" → "Belly Bee Breathing"
 * replacements (page title, splash and heading; the idle-screen message).
 */
const NAME_EDITS = Object.freeze({ 'belly/index.html': 3, 'belly/index.js': 1 });

/*
 * The release edits only add CSS, change the one S3 cue string, or (Stage 4,
 * D-S4-03) add the Back guard above; no breathing logic, timing or markup
 * changes. Removing the added "Student App integration" blocks (and restoring
 * the S3 string and the Back handlers) must give back the verified source
 * byte for byte.
 */
test('release edits are added CSS blocks, the one S3 cue string, the D-S4-03 Back guard and the Belly Bee Breathing name: removing them restores the verified source', () => {
  const raw = (name) => readFileSync(new URL(name, dir), 'latin1');
  const digest = (text) => createHash('sha256').update(Buffer.from(text, 'latin1')).digest('hex');
  const marker = '/* Student App integration';
  for (const name of Object.keys(INTEGRATION_EDITS)) {
    const text = raw(name);
    let original = text;
    if (BACK_EDITS[name]) {
      const [edited, verified] = BACK_EDITS[name];
      assert.equal(original.split(edited).length, 2, `${name}: the D-S4-03 Back guard appears exactly once`);
      original = original.replace(edited, verified);
    }
    if (NAME_EDITS[name]) {
      const [renamed, verified] = [Buffer.from('Belly Bee Breathing', 'utf8').toString('latin1'), 'Belly Breathing'];
      assert.equal(original.split(renamed).length - 1, NAME_EDITS[name], `${name}: the approved name appears ${NAME_EDITS[name]} times`);
      original = original.replaceAll(renamed, verified);
    }
    if (name.endsWith('.css')) original = original.slice(0, original.indexOf(marker));
    else if (name.endsWith('.html')) original = original.replace(/\/\* Student App integration[^]*?(?=<\/style>)/, '');
    else original = original.replace("['Inhale','Hold gently','Exhale'][i]", "['Inhale','Hold','Exhale'][i]");
    assert.notEqual(original, text, `${name} has no integration edit`);
    assert.equal(digest(original), VERIFIED[name], `${name} differs from the verified source outside its integration blocks`);
  }
});

test('Stage 3: dedicated layouts replace the Stage 2 sticky controls in all six exercises', () => {
  const read = (name) => readFileSync(new URL(name, dir), 'utf8');
  for (const name of ['4-7-8/style.css', 'belly/index.css', 'box/style.css', 'deep/style.css', 'lip/index.css', 'gentle/index.html']) {
    const text = read(name);
    assert.match(text, /Student App integration, Stage 3 \(approved Option C/, name);
    assert.doesNotMatch(text, /position:sticky/, name);
    assert.match(text, /@media \(orientation:landscape\) and \(max-height:520px\)/, name);
  }
  const host = readFileSync(new URL('../src/features/games/cognitive.css', import.meta.url), 'utf8');
  assert.match(host, /@media \(orientation: landscape\) and \(max-height: 500px\), \(orientation: portrait\) and \(max-height: 680px\) and \(max-width: 500px\) \{\s*\.app-shell--game:has\(\.pf-page\) \.student-nav \{ display: none; \}/);
});

const APPROVED_NAMES = ['Belly Bee Breathing', 'Box Breathing', '4-7-8 Breathing', 'Deep Breathing', 'Pursed-Lip Breathing', 'Gentle Rhythm Breathing'];

test('Breathing exercises row: six playable exercises, no Nadi Shodhana, Deep Breathing added', () => {
  const row = cognitiveCategories.find(({ name }) => name === BREATHING_CATEGORY);
  assert.deepEqual(row.games.map(({ name }) => name), APPROVED_NAMES);
  assert.ok(row.games.every(({ status }) => status === 'playable'));
  assert.deepEqual(row.games.map(({ link }) => link), PRANAYAMA_EXERCISES.map(({ route }) => route));
  assert.deepEqual(PRANAYAMA_EXERCISES.map(({ name }) => name), APPROVED_NAMES);
  for (const exercise of PRANAYAMA_EXERCISES) assert.equal(GAME_LINKS[exercise.name], exercise.route);
  assert.equal(totalGames(), 73);
  assert.equal(searchGames('nadi').length, 0);
});

test('S1: the gentle exercise is never advertised as the Wim Hof method', () => {
  const gentle = cognitiveCategories.flatMap(({ games }) => games).find(({ name }) => name === 'Gentle Rhythm Breathing');
  assert.equal(gentle.description, 'Follow a gentle breathing rhythm with Frosty. Breathe comfortably and follow the on-screen guidance.');
  assert.equal(gentle.link, '#/student/cognitive/breathing/gentle');
  const text = cognitiveCategories.flatMap(({ name, games }) => [name, ...games.flatMap((g) => [g.name, g.description])]).join(' ');
  assert.doesNotMatch(text, /wim|hof/i);
  assert.equal(searchGames('wim').length, 0);
  assert.equal(searchGames('hof').length, 0);
  // Nor in any URL the student sees.
  for (const { url, route, path } of PRANAYAMA_EXERCISES) for (const value of [url.slice(url.indexOf('/src/')), route, path]) assert.doesNotMatch(value, /wim|hof|%20| /i);
});

test('D4: the safety reminder is the approved wording, word for word', () => {
  assert.equal(SAFETY_NOTICE, 'A gentle reminder: Breathe comfortably and follow the on-screen pace. Never force your breathing or extend a breathing pause beyond what feels comfortable. Stop the exercise and breathe normally if you feel dizzy, uncomfortable or short of breath. Tell a trusted adult if you continue to feel unwell.');
  const source = readFileSync(new URL('../src/features/games/pranayama-page.js', import.meta.url), 'utf8');
  assert.match(source, /notice\.remove\(\)/, 'the reminder is shown until the student dismisses it');
});

test('exercise routes are student routes under Cognitive, one per exercise, not nav tabs', () => {
  for (const exercise of PRANAYAMA_EXERCISES) {
    const route = resolveRoute(exercise.path);
    assert.equal(route.path, exercise.path);
    assert.equal(route.audience, 'student');
    assert.equal(route.tab, '/student/cognitive');
    assert.equal(route.label, exercise.name);
    assert.equal(typeof route.render, 'function');
    assert.equal(headerModeFor(exercise.path), null);
    assert.ok(!studentPages.some(({ path }) => path === exercise.path));
    assert.equal(studentGamePages.filter(({ path }) => path === exercise.path).length, 1);
    assert.equal(pranayamaExercise(exercise.id), exercise);
  }
  assert.equal(pranayamaExercise('wim'), null);
  // An unknown exercise path is not silently mapped to an exercise.
  assert.equal(resolveRoute('/student/cognitive/breathing/unknown').path, '*');
});

test('exercise routes use the same student guard as every other student page', () => {
  for (const { path } of PRANAYAMA_EXERCISES) {
    assert.equal(guardAppRoute(path, { role: 'student', setupComplete: true }), null);
    assert.equal(guardAppRoute(path, null), guardAppRoute('/student/cognitive', null));
    assert.equal(guardAppRoute(path, { role: 'parent', setupComplete: true }), guardAppRoute('/student/cognitive', { role: 'parent', setupComplete: true }));
    assert.equal(guardAppRoute(path, { role: 'student', setupComplete: false }), guardAppRoute('/student/cognitive', { role: 'student', setupComplete: false }));
  }
});

test('integrated copies equal the verified build, except the documented release edits (SHA-256)', () => {
  for (const exercise of PRANAYAMA_EXERCISES) assert.ok(exercise.url.endsWith(`/src/features/games/pranayama/${exercise.id}/index.html`));
  for (const [name, hash] of Object.entries(VERIFIED)) {
    assert.ok(existsSync(new URL(name, dir)), `missing ${name}`);
    const edit = INTEGRATION_EDITS[name];
    assert.equal(sha256(name), edit ? edit[1] : hash, edit ? `${name} (${edit[0]})` : name);
    if (edit) assert.notEqual(edit[1], hash);
  }
  const files = PRANAYAMA_EXERCISES.flatMap(({ id }) => readdirSync(new URL(`${id}/`, dir)).map((file) => `${id}/${file}`)).sort();
  assert.deepEqual(files, Object.keys(VERIFIED).sort());
  assert.deepEqual(readdirSync(dir).sort(), ['.gitattributes', ...PRANAYAMA_EXERCISES.map(({ id }) => id)].sort());
  assert.match(readFileSync(new URL('.gitattributes', dir), 'utf8'), /^\*\.html -text$[\s\S]*^\*\.js -text$[\s\S]*^\*\.css -text$/m);
});

/* ---------- host-controlled exit (guardExerciseWindow) ---------- */

function fakeExerciseWindow({ backTag = 'BUTTON' } = {}) {
  const win = new EventTarget();
  let backCalls = 0;
  class History { back() { backCalls += 1; } get length() { return 1; } }
  win.history = new History();
  const back = { tagName: backTag, href: '../../games.php', setAttribute(name, value) { this[name] = value; } };
  win.document = { getElementById: (id) => (id === 'back' ? back : null) };
  return { win, back, nativeBackCalls: () => backCalls };
}

test('exit guard: the exercise\'s history.back() becomes the app\'s exit and never moves the tab\'s history', () => {
  const { win, nativeBackCalls } = fakeExerciseWindow();
  let exits = 0;
  assert.equal(guardExerciseWindow(win, { exit: () => { exits += 1; }, exitHref: 'http://app/#/student/cognitive' }), true);
  win.history.back();
  assert.equal(exits, 1);
  assert.equal(nativeBackCalls(), 0);
  // Every exercise takes its own "leave" branch, never the close-tab hint, help or games.php fallback.
  assert.equal(win.history.length, 2);
});

test('exit guard: 4-7-8\'s Back link points at the app instead of games.php; button Backs are left alone', () => {
  const link = fakeExerciseWindow({ backTag: 'A' });
  guardExerciseWindow(link.win, { exit() {}, exitHref: 'http://app/frontend/index.html#/student/cognitive' });
  assert.equal(link.back.href, 'http://app/frontend/index.html#/student/cognitive');
  const plain = fakeExerciseWindow({ backTag: 'BUTTON' });
  guardExerciseWindow(plain.win, { exit() {}, exitHref: 'x' });
  assert.equal(plain.back.href, '../../games.php');
});

test('B9: pressing the app\'s non-interactive chrome keeps focus in the exercise; buttons and links still take focus', () => {
  const press = (target, button = 0) => {
    const event = { button, target, prevented: false, preventDefault() { this.prevented = true; } };
    keepExerciseFocus(event);
    return event.prevented;
  };
  const chrome = { closest: () => null }; // title, bar, page margins
  const control = { closest: (sel) => (sel.includes('button') ? {} : null) }; // Back pill, nav links, "Got it"
  assert.equal(press(chrome), true);
  assert.equal(press(control), false);
  assert.equal(press(chrome, 2), false, 'right-click is left alone');
  assert.equal(press(null), true, 'a press with no element target still keeps focus');
  const source = readFileSync(new URL('../src/features/games/pranayama-page.js', import.meta.url), 'utf8');
  assert.match(source, /document\.addEventListener\('mousedown', keepExerciseFocus\)/);
  assert.match(source, /document\.removeEventListener\('mousedown', keepExerciseFocus\)/, 'removed when the exercise closes');
});

test('exit guard refuses windows it cannot guard; the frame check rejects foreign or unreadable documents', () => {
  assert.equal(guardExerciseWindow(null, { exit() {}, exitHref: 'x' }), false);
  assert.equal(guardExerciseWindow({ history: null }, { exit() {}, exitHref: 'x' }), false);
  const url = 'http://app/frontend/src/features/games/pranayama/box/index.html';
  assert.equal(isExerciseDocument({ contentWindow: { location: { href: url } } }, url), true);
  assert.equal(isExerciseDocument({ contentWindow: { location: { href: `${url}#x` } } }, url), true);
  assert.equal(isExerciseDocument({ contentWindow: { location: { href: 'http://app/frontend/src/features/games/games.php' } } }, url), false);
  assert.equal(isExerciseDocument({ get contentWindow() { throw new Error('cross-origin'); } }, url), false);
  assert.equal(isExerciseDocument({ contentWindow: null }, url), false);
});
