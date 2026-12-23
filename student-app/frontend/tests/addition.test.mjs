// Addition Game integration (Cognitive Games → Math Games → Addition).
// Fictional students and fictional phone numbers only.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createMockSessionStore } from '../src/services/auth/mock-session.js';
import { GAME_LINKS, cognitiveCategories } from '../src/features/games/cognitive-data.js';
import { ADDITION_GAME_URL, ADDITION_PATH } from '../src/features/games/addition-page.js';
import { resolveRoute, studentGamePages } from '../src/app/routes.js';
import { headerModeFor } from '../src/shared/layouts/student-layout.js';
import {
  ADDITION_ROUTE_URL, COGNITIVE_URL, MOCK_ACCOUNT_ID, STUDENT_LOGIN_URL, gameStudentId, readStudioStudent,
} from '../src/features/games/addition/js/studio-session.js';

const GAME_ID_RULE = /^[A-Za-z0-9_-]{1,32}$/; // the game's unchanged rule
const subtle = webcrypto.subtle;
const source = (path) => readFileSync(new URL(`../src/features/games/addition/${path}`, import.meta.url), 'utf8');

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

const PROFILE = { displayName: 'Mira', name: 'Mira Test', classLevel: '4', classLabel: 'Class 4' };

/** `profile: null` leaves Get Details unfinished. */
function signedInStudent(accountId = '9000000001', profile = PROFILE) {
  const session = createMockSessionStore(memoryStorage());
  session.start({ role: 'student', purpose: 'signup', accountId, name: 'Mira Test' });
  if (profile !== null) session.completeSetup('student', profile);
  return session;
}

/* ---------- Student App wiring ---------- */

test('Addition is playable under Math Games and links to its own student route', () => {
  const math = cognitiveCategories.find(({ id }) => id === 'math-games');
  const game = math.games.find(({ name }) => name === 'Addition');
  assert.equal(game.status, 'playable');
  assert.equal(game.link, '#/student/cognitive/addition');
  assert.equal(GAME_LINKS.Addition, `#${ADDITION_PATH}`);
});

test('Addition route renders inside the student frame with the Cognitive tab highlighted', () => {
  assert.equal(ADDITION_PATH, '/student/cognitive/addition');
  const page = studentGamePages.find(({ path }) => path === ADDITION_PATH);
  assert.equal(page.tab, '/student/cognitive');
  assert.equal(page.label, 'Addition');
  const route = resolveRoute(ADDITION_PATH);
  assert.equal(route.path, ADDITION_PATH);
  assert.equal(route.audience, 'student');
  assert.equal(headerModeFor(ADDITION_PATH), null);
  assert.match(ADDITION_GAME_URL, /\/features\/games\/addition\/index\.html$/);
});

test('existing game integrations are unchanged and listed first', () => {
  // The existing four come first; later integrations (Pranayama breathing exercises) follow them.
  assert.deepEqual(studentGamePages.slice(0, 4).map(({ path }) => path), [
    '/student/cognitive/memory-sequence', '/student/cognitive/adaptive-training', ADDITION_PATH, '/student/cognitive/mindfulness']);
});

test('game pages resolve to the Student App pages on the same origin', () => {
  assert.match(COGNITIVE_URL, /\/frontend\/index\.html#\/student\/cognitive$/);
  assert.match(ADDITION_ROUTE_URL, /\/frontend\/index\.html#\/student\/cognitive\/addition$/);
  assert.match(STUDENT_LOGIN_URL, /\/frontend\/src\/features\/auth\/login-ui\.html#student-login$/);
});

/* ---------- namespaced SHA-256 game IDs ---------- */

test('game ID is the namespaced SHA-256 mapping, 32 characters, within the game ID rule', async () => {
  const id = await gameStudentId('9000000001', { subtle });
  const expected = `m${createHash('sha256').update('dinsii-addition:mock-v1:9000000001').digest('hex').slice(0, 31)}`;
  assert.equal(id, expected);
  assert.equal(id.length, 32);
  assert.match(id, GAME_ID_RULE);
  assert.ok(!id.includes('9000000001'));
});

test('game ID is stable for the same account and different for different accounts', async () => {
  assert.equal(await gameStudentId('9000000001', { subtle }), await gameStudentId('9000000001', { subtle }));
  assert.notEqual(await gameStudentId('9000000001', { subtle }), await gameStudentId('9000000002', { subtle }));
  assert.notEqual(await gameStudentId('9000000002', { subtle }), await gameStudentId('parent-9000000002-child', { subtle }));
});

test('mock IDs and UUIDs use separate namespaces; UUIDs are case-insensitive', async () => {
  const uuid = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
  const fromUuid = await gameStudentId(uuid, { subtle });
  assert.equal(fromUuid, `u${createHash('sha256').update(`dinsii-addition:uuid-v1:${uuid}`).digest('hex').slice(0, 31)}`);
  assert.equal(await gameStudentId(uuid.toUpperCase(), { subtle }), fromUuid);
  assert.match(fromUuid, GAME_ID_RULE);
  assert.equal((await gameStudentId('9000000001', { subtle }))[0], 'm');
});

test('unsupported account IDs and missing secure hashing are refused (never the raw ID)', async () => {
  for (const bad of ['', 'someone@example.com', '12345', '../x', 'parent--child', null, 42]) {
    await assert.rejects(gameStudentId(bad, { subtle }), /Unsupported/);
  }
  await assert.rejects(gameStudentId('9000000001', { subtle: null }), /Secure hashing/);
});

test('every Student App student ID format is accepted; nothing else', () => {
  for (const ok of ['9000000001', '6123456789', 'parent-9000000002-child']) assert.ok(MOCK_ACCOUNT_ID.test(ok), ok);
  for (const no of ['5123456789', '900000000', '90000000011', 'parent-someone@example.com-child', 'parent-undefined-child']) {
    assert.ok(!MOCK_ACCOUNT_ID.test(no), no);
  }
});

/* ---------- reading the signed-in student ---------- */

test('signed-in student: hashed ID, Get Details name and class', async () => {
  const student = await readStudioStudent({ session: signedInStudent(), subtle });
  assert.deepEqual(student, {
    studentId: await gameStudentId('9000000001', { subtle }), studentName: 'Mira', classLevel: '4',
  });
});

test('parent-created child account plays with its own ID, never the parent\'s', async () => {
  const session = createMockSessionStore(memoryStorage());
  session.start({ role: 'parent', purpose: 'login', accountId: '9000000002' });
  session.openChildAccount({ displayName: 'Kabir', classLevel: '2' });
  const student = await readStudioStudent({ session, subtle });
  assert.equal(student.studentId, await gameStudentId('parent-9000000002-child', { subtle }));
  assert.notEqual(student.studentId, await gameStudentId('9000000002', { subtle }));
  assert.equal(student.studentName, 'Kabir');
});

test('nobody suitable signed in: no session, parent session, unfinished onboarding, edited ID', async () => {
  assert.equal(await readStudioStudent({ session: createMockSessionStore(memoryStorage()), subtle }), null);

  const parent = createMockSessionStore(memoryStorage());
  parent.start({ role: 'parent', purpose: 'login', accountId: '9000000002' });
  assert.equal(await readStudioStudent({ session: parent, subtle }), null);

  assert.equal(await readStudioStudent({ session: signedInStudent('9000000003', null), subtle }), null);

  const edited = { get: () => ({ role: 'student', setupComplete: true, accountId: 'someone-else' }), studentAccount: () => null };
  assert.equal(await readStudioStudent({ session: edited, subtle }), null);
});

test('name and class fallbacks stay within the game API limits and never use the ID', async () => {
  const noProfile = { get: () => ({ role: 'student', setupComplete: true, accountId: '9000000004' }), studentAccount: () => ({ name: 'Asha Example' }) };
  assert.equal((await readStudioStudent({ session: noProfile, subtle })).studentName, 'Asha Example');
  assert.equal((await readStudioStudent({ session: noProfile, subtle })).classLevel, '');

  const nothing = { get: () => ({ role: 'student', setupComplete: true, accountId: '9000000004' }), studentAccount: () => null };
  assert.equal((await readStudioStudent({ session: nothing, subtle })).studentName, 'Friend');

  const long = signedInStudent('9000000005', { displayName: 'N'.repeat(60), classLabel: 'C'.repeat(30) });
  const student = await readStudioStudent({ session: long, subtle });
  assert.equal(student.studentName.length, 40);
  assert.equal(student.classLevel.length, 20);
});

test('the student ID never comes from the URL, form fields or game localStorage', async () => {
  const planted = memoryStorage();
  planted.setItem('dinsii.student', JSON.stringify({ id: 'planted', name: 'Planted' }));
  const previous = globalThis.localStorage;
  globalThis.localStorage = planted;
  try {
    const student = await readStudioStudent({ session: signedInStudent(), subtle });
    assert.equal(student.studentId, await gameStudentId('9000000001', { subtle }));
  } finally {
    if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous;
  }
  const adapter = source('js/studio-session.js');
  const app = source('js/app.js');
  for (const text of [adapter, app]) {
    assert.ok(!/localStorage\.(get|set)Item|location\.search|URLSearchParams|querySelector\("#sid"\)/.test(text));
  }
});

/* ---------- integration edits to the copied game frontend ---------- */

test('game login is not in the active flow; welcome/login screens are kept but unused', () => {
  const app = source('js/app.js');
  assert.ok(!/from "\.\/screens\/(welcome|login)\.js"|welcomeScreen\(|loginScreen\(/.test(app));
  assert.match(app, /readStudioStudent\(\)/);
  assert.match(app, /api\.createStudent\(/);
  assert.match(app, /app\.openDashboard\(student\.studentId\)/);
  assert.match(app, /remember\(\) \{\},/);
  assert.match(app, /rememberedStudent\(\) \{ return null; \}/);
  assert.match(source('js/screens/welcome.js'), /export function welcomeScreen/);
  assert.match(source('js/screens/login.js'), /export function loginScreen/);
  assert.ok(!/"Switch"\)/.test(source('js/screens/dashboard.js')));
});

test('game assets and API are same-origin paths with no host or port', () => {
  const api = source('js/api.js');
  assert.match(api, /const API_BASE = "\/api\/cognitive-games\/addition";/);
  assert.match(api, /fetch\(API_BASE \+ path,/);
  assert.ok(!/localhost|127\.0\.0\.1|https?:\/\//.test(api));
  const html = source('index.html');
  assert.ok(!html.includes('/static/'));
  assert.match(html, /<script type="module" src="\.\/js\/app\.js"><\/script>/);
});
