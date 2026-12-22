/**
 * Host lifecycle SIMULATIONS for the English page.
 *
 * The page is mounted in the app by english-route.js (#/student/learn/english),
 * which calls destroy() on route exit and reset() when the mock student
 * changes; english-route.test.mjs covers that host. The centralized
 * authentication layer and its session events are not finalized yet.
 * SimulatedHost and SimulatedSession are test doubles for any host that mounts
 * the page and owns the session. They prove the page behaves correctly when
 * such a host calls destroy() and reset() and changes the token behind the
 * client it supplied.
 *
 * The real english-reads.js client is used with a fake fetch, so the token
 * reaches requests exactly as it would in production: only via getAccessToken.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createEnglishReadsClient } from '../src/services/api/english-reads.js';
import { renderEnglishLearnPage } from '../src/features/learn/english/english-learn-page.js';
import { createFakeDocument, text } from './helpers/fake-dom.mjs';

// Synthetic API-01 snapshots, loaded in tests only.
const fixtures = JSON.parse(readFileSync(
  new URL('../../../backend/docs/integration/english-read-fixtures.json', import.meta.url),
  'utf8',
));
const SUBJECT_ID = fixtures.subjects.subjects[0].id;
const CHAPTER_ID = fixtures.chapter.chapter.id;
const CONCEPT_ID = fixtures.lesson.id;
const API = 'https://api.example.test/api/v1';
const PATHS = {
  subjects: '/curriculum/subjects',
  chapters: `/curriculum/subjects/${SUBJECT_ID}/chapters`,
  concepts: `/learn/chapters/${CHAPTER_ID}/concepts`,
  concept: `/learn/concepts/${CONCEPT_ID}`,
};

const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = () => {
    throw new Error('Real network access is not allowed in tests.');
  };
});
test.after(() => {
  globalThis.fetch = realFetch;
});

const settle = async () => {
  for (let index = 0; index < 20; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

/** Each simulated account sees its own lesson text, so any leak is visible. */
function bodiesFor(account) {
  const chapter = structuredClone(fixtures.chapter);
  chapter.concepts[0].title_en = `${account} lesson title`;
  const lesson = structuredClone(fixtures.lesson);
  lesson.title_en = `${account} lesson title`;
  lesson.summary_en = `${account} private summary`;
  lesson.key_points = [{ order_no: 1, text: `${account} key point` }];
  return {
    [PATHS.subjects]: fixtures.subjects,
    [PATHS.chapters]: fixtures.chapters,
    [PATHS.concepts]: chapter,
    [PATHS.concept]: lesson,
  };
}

/**
 * Stand-in for a future central session. It owns the token; the page never
 * sees it. `revoke()` simulates the backend answering 403 for this student.
 */
class SimulatedSession {
  constructor(account) {
    this.account = account;
    this.revoked = new Set();
  }

  get token() {
    return this.account ? `token-${this.account}` : null;
  }

  getAccessToken = () => this.token;

  signOut() {
    this.account = null;
  }

  switchTo(account) {
    this.account = account;
  }

  revoke(account) {
    this.revoked.add(account);
  }
}

/**
 * Stand-in for the backend: answers by bearer token. A path in `held` waits
 * until released, to create slow responses on purpose.
 */
function createBackend(session) {
  const calls = [];
  const held = new Map();
  const fetch = async (url, init) => {
    const path = url.slice(API.length);
    const authorization = init.headers.get('Authorization');
    calls.push({ path, authorization });
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const account = authorization?.replace(/^Bearer token-/, '') ?? null;
    const respond = () => {
      if (!account) return json(fixtures.errors['401'], 401);
      if (session.revoked.has(account)) return json(fixtures.errors['403'], 403);
      return json(bodiesFor(account)[path]);
    };
    if (!held.has(path)) return respond();
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      held.get(path).push(() => resolve(respond()));
    });
  };
  return {
    fetch,
    calls,
    hold(path) {
      held.set(path, []);
    },
    release(path) {
      const waiters = held.get(path) ?? [];
      held.delete(path);
      for (const resolve of waiters) resolve();
    },
  };
}

/**
 * Stand-in for a future host: swaps screens in one root the way the hash
 * router does (replaceChildren) and calls destroy() when English is left.
 */
class SimulatedHost {
  constructor({ document, session, backend }) {
    this.document = document;
    this.session = session;
    this.backend = backend;
    this.root = document.createElement('main');
    document.body.append(this.root);
    this.english = null;
    this.destroyCalls = 0;
    this.signInRequests = 0;
  }

  openEnglish() {
    const client = createEnglishReadsClient({
      baseUrl: 'https://api.example.test',
      getAccessToken: this.session.getAccessToken,
      fetch: this.backend.fetch,
    });
    this.english = renderEnglishLearnPage({
      client,
      document: this.document,
      onSignInRequired: () => {
        this.signInRequests += 1;
      },
    });
    const destroy = this.english.destroy;
    this.english = { ...this.english, destroy: () => { this.destroyCalls += 1; destroy(); } };
    this.root.replaceChildren(this.english.element);
    return this.english;
  }

  openOther() {
    this.english?.destroy();
    this.root.replaceChildren(this.document.createElement('section'));
  }
}

function setup(account = 'Alpha') {
  const document = createFakeDocument();
  const session = new SimulatedSession(account);
  const backend = createBackend(session);
  const host = new SimulatedHost({ document, session, backend });
  return { document, session, backend, host };
}

async function openLesson(page) {
  await settle();
  page.element.querySelector('button.english-learn__chapter').click();
  await settle();
  page.element.querySelector('button.english-learn__lesson').click();
  await settle();
}

test('the page takes its client from the host and reads only through it', async () => {
  const { host, backend } = setup();
  const page = host.openEnglish();
  await openLesson(page);
  assert.match(text(page.element), /Alpha private summary/);
  assert.deepEqual(backend.calls.map((call) => call.path), Object.values(PATHS));
  assert.ok(backend.calls.every((call) => call.authorization === 'Bearer token-Alpha'));
});

test('leaving the page calls destroy once and a late response never comes back', async () => {
  const { host, backend } = setup();
  const page = host.openEnglish();
  await settle();
  page.element.querySelector('button.english-learn__chapter').click();
  await settle();
  backend.hold(PATHS.concept);
  page.element.querySelector('button.english-learn__lesson').click();
  await settle();
  const oldButton = page.element.querySelector('button.learn-breadcrumb__link');

  host.openOther();
  assert.equal(host.destroyCalls, 1);
  assert.equal(page.element.isConnected, false);
  backend.release(PATHS.concept);
  await settle();

  assert.equal(text(page.element).includes('Alpha'), false);
  assert.equal(page.element.querySelector('.learn-page__content').children.length, 0);
  assert.equal(page.hasPendingRetry(), false);
  const before = backend.calls.length;
  oldButton.click();
  await settle();
  assert.equal(backend.calls.length, before, 'a destroyed page makes no requests');
});

test('a simulated logout followed by reset() leaves no learner content', async () => {
  const { host, session } = setup();
  const page = host.openEnglish();
  await openLesson(page);
  assert.match(text(page.element), /Alpha key point/);

  session.signOut();
  page.reset();
  await settle();

  assert.equal(text(page.element).includes('Alpha'), false);
  assert.equal(page.element.querySelector('section.english-learn__error').getAttribute('data-error'), 'sign_in_required');
  assert.equal(page.hasPendingRetry(), false);
  page.element.querySelector('button.english-learn__sign-in').click();
  assert.equal(host.signInRequests, 1);
});

test('a simulated account switch shows only the new account, even if an old read finishes late', async () => {
  const { host, session, backend } = setup();
  const page = host.openEnglish();
  await settle();
  page.element.querySelector('button.english-learn__chapter').click();
  await settle();
  backend.hold(PATHS.concept);
  page.element.querySelector('button.english-learn__lesson').click();
  await settle();

  session.switchTo('Beta');
  page.reset();
  backend.release(PATHS.concept);
  await settle();
  assert.equal(text(page.element).includes('Alpha'), false);

  await openLesson(page);
  assert.match(text(page.element), /Beta private summary/);
  assert.equal(text(page.element).includes('Alpha'), false);
  const afterSwitch = backend.calls.slice(backend.calls.findIndex((call) => call.authorization === 'Bearer token-Beta'));
  assert.ok(afterSwitch.length > 0 && afterSwitch.every((call) => call.authorization === 'Bearer token-Beta'));
});

test('revoked access removes learner content, and access comes back only after reset()', async () => {
  const { host, session } = setup();
  const page = host.openEnglish();
  await openLesson(page);
  assert.match(text(page.element), /Alpha private summary/);

  session.revoke('Alpha');
  page.element.querySelector('button.learn-breadcrumb__link').click();
  await settle();
  assert.equal(page.element.querySelector('section.english-learn__error').getAttribute('data-error'), 'consent_required');
  assert.equal(text(page.element).includes('Alpha'), false);
  assert.equal(page.element.querySelector('.english-learn__breadcrumb'), null);
  assert.equal(page.hasPendingRetry(), false);

  session.revoked.clear();
  page.reset();
  await openLesson(page);
  assert.match(text(page.element), /Alpha private summary/);
});
