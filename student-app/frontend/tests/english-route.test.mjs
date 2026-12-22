/**
 * Phase 9: the English route, its fixture transport, its lifecycle and the
 * click-to-load video player. No real network: global fetch throws.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ENGLISH_READ_ERROR,
  EnglishReadError,
  createEnglishReadsClient,
} from '../src/services/api/english-reads.js';
import {
  FIXTURE_IDS,
  FIXTURE_ORIGIN,
  FIXTURE_SCENARIOS,
  createEnglishFixtureClient,
  createFixtureFetch,
} from '../src/features/learn/english/english-fixtures.js';
import { ENGLISH_PATH, LEARN_HREF, mockStudentKey, renderEnglishRoute } from '../src/features/learn/english/english-route.js';
import { renderEnglishLearnPage } from '../src/features/learn/english/english-learn-page.js';
import {
  PROVIDER_ID_PATTERNS,
  VIDEO_FRAME_POLICY,
  VIDEO_UNAVAILABLE_REASON,
  buildEmbedUrl,
  isApprovedEmbedUrl,
  isBlockedVideoId,
  videoState,
} from '../src/features/learn/english/english-video.js';
import { appRoutes, resolveRoute } from '../src/app/routes.js';
import { attributeValues, createFakeDocument, text } from './helpers/fake-dom.mjs';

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

// Synthetic IDs that only match the provider formats. No provider is contacted.
const YT_ID = 'aB3_x-9ZqLm';
const VIMEO_ID = '76979871';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

test('every fixture body passes the real API-01 client checks', async () => {
  const client = createEnglishFixtureClient();
  const { subjects } = await client.listSubjects();
  const english = subjects.find((subject) => subject.code === 'english');
  assert.equal(english.id, FIXTURE_IDS.subject);
  const { chapters } = await client.listChapters(english.id);
  assert.deepEqual(chapters.map((chapter) => chapter.id), FIXTURE_IDS.chapters);
  let lessons = 0;
  for (const chapter of chapters) {
    const list = await client.listChapterConcepts(chapter.id);
    assert.equal(list.concepts.length, chapter.concepts.length);
    for (const concept of list.concepts) {
      const lesson = await client.getConcept(concept.id);
      assert.equal(lesson.id, concept.id);
      for (const question of lesson.questions) {
        for (const option of question.options) {
          assert.deepEqual(Object.keys(option).sort(), ['id', 'order_no', 'text'], 'no answer data');
        }
      }
      lessons += 1;
    }
  }
  assert.equal(lessons, Object.keys(FIXTURE_IDS.lessons).length);
});

test('no fixture video can reach a provider', async () => {
  const client = createEnglishFixtureClient();
  for (const conceptId of Object.values(FIXTURE_IDS.lessons)) {
    const { video } = await client.getConcept(conceptId);
    assert.equal(videoState(video).status, 'unavailable', conceptId);
  }
});

test('the fixture transport answers only GET reads on the fixture origin', async () => {
  const fetch = createFixtureFetch();
  await assert.rejects(fetch('https://api.example.test/api/v1/curriculum/subjects', {}), TypeError);
  await assert.rejects(fetch(`${FIXTURE_ORIGIN}/other`, {}), TypeError);
  await assert.rejects(fetch(`${FIXTURE_ORIGIN}/api/v1/curriculum/subjects`, { method: 'POST' }), TypeError);
  await assert.rejects(fetch(`${FIXTURE_ORIGIN}/api/v1/curriculum/subjects`, { body: '{}' }), TypeError);
  const response = await fetch(`${FIXTURE_ORIGIN}/api/v1/curriculum/subjects`, {});
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const missing = await fetch(`${FIXTURE_ORIGIN}/api/v1/learn/concepts/${'0'.repeat(8)}-0000-4000-8000-${'9'.repeat(12)}`, {});
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: { code: 'not_found', message: 'Not found.', details: null } });
  assert.throws(() => createFixtureFetch({ scenario: 'live' }), TypeError);
});

test('fixture scenarios map to the API-01 failure categories', async () => {
  const cases = {
    signedOut: [ENGLISH_READ_ERROR.AUTHENTICATION, 'authentication_required'],
    consentRequired: [ENGLISH_READ_ERROR.FORBIDDEN, 'consent_required'],
    suspended: [ENGLISH_READ_ERROR.FORBIDDEN, 'account_suspended'],
    restricted: [ENGLISH_READ_ERROR.FORBIDDEN, 'forbidden'],
    notFound: [ENGLISH_READ_ERROR.NOT_FOUND, 'not_found'],
    unavailable: [ENGLISH_READ_ERROR.SERVER, 'authentication_unavailable'],
  };
  for (const [scenario, [category, code]] of Object.entries(cases)) {
    const error = await createEnglishFixtureClient({ scenario }).listSubjects().catch((caught) => caught);
    assert.ok(error instanceof EnglishReadError, scenario);
    assert.equal(error.category, category, scenario);
    assert.equal(error.code, code, scenario);
  }
  assert.deepEqual((await createEnglishFixtureClient({ scenario: 'noSubjects' }).listSubjects()).subjects, []);
  assert.ok(Object.keys(FIXTURE_SCENARIOS).includes('default'));
});

test('a delayed fixture read can be cancelled', async () => {
  const client = createEnglishFixtureClient({ delayMs: 50 });
  const controller = new AbortController();
  const pending = client.listSubjects({ signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('the fixture module sends no token and holds no storage or live origin', () => {
  const source = readFileSync(new URL('../src/features/learn/english/english-fixtures.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.match(code, /getAccessToken: \(\) => null/);
  assert.doesNotMatch(code, /localStorage|sessionStorage|globalThis\.fetch|supabase|https:\/\/(?!english-fixtures\.invalid)/i);
});

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

test('the English route keeps the Learn tab and the normal student shell', () => {
  const route = resolveRoute(ENGLISH_PATH, appRoutes);
  assert.equal(route.path, '/student/learn/english');
  assert.equal(route.tab, '/student/learn');
  assert.equal(route.section, true);
  assert.equal(route.audience, 'student');
  assert.equal(LEARN_HREF, '#/student/learn');
  const layout = readFileSync(new URL('../src/shared/layouts/student-layout.js', import.meta.url), 'utf8');
  assert.match(layout, /if \(activePage\.tab && !activePage\.section\) shell\.classList\.add\('app-shell--game'\);/);
});

test('the mock student key covers role, account and sign-in time only', () => {
  assert.equal(mockStudentKey(null), null);
  assert.equal(mockStudentKey({ role: 'parent', setupComplete: true }), null);
  const a = mockStudentKey({ role: 'student', accountId: 'a', startedAt: '1', setupComplete: true });
  assert.notEqual(a, mockStudentKey({ role: 'student', accountId: 'b', startedAt: '1', setupComplete: true }));
  assert.notEqual(a, mockStudentKey({ role: 'student', accountId: 'a', startedAt: '2', setupComplete: true }));
  assert.equal(a, mockStudentKey({ role: 'student', accountId: 'a', startedAt: '1', setupComplete: false }));
});

// ---------------------------------------------------------------------------
// Route lifecycle
// ---------------------------------------------------------------------------

function createHost({ apiMode = 'mock', student = 'student-a' } = {}) {
  const document = createFakeDocument();
  const docEvents = new EventTarget();
  document.addEventListener = docEvents.addEventListener.bind(docEvents);
  document.removeEventListener = docEvents.removeEventListener.bind(docEvents);
  document.dispatchEvent = docEvents.dispatchEvent.bind(docEvents);
  document.visibilityState = 'visible';

  const window = new EventTarget();
  const counts = { reloads: 0, clients: 0, listSubjects: 0 };
  window.location = { reload: () => { counts.reloads += 1; } };
  const host = { student, counts, document, window };
  host.element = renderEnglishRoute({
    window,
    document,
    config: { apiMode },
    getStudentKey: () => host.student,
    createClient: () => {
      counts.clients += 1;
      const client = createEnglishFixtureClient();
      return {
        ...client,
        listSubjects: (options) => {
          counts.listSubjects += 1;
          return client.listSubjects(options);
        },
      };
    },
  });
  document.body.append(host.element);
  return host;
}

const pageEvent = (type, persisted = false) => Object.assign(new Event(type), { persisted });

test('outside mock mode no client is created and a notice is shown', () => {
  const host = createHost({ apiMode: 'http' });
  assert.equal(host.counts.clients, 0);
  assert.match(text(host.element), /English lessons are not connected yet/);
  assert.equal(host.element.querySelector('a.english-learn__restart').href, '#/student/learn');
});

test('route exit (hashchange) destroys the page once and detaches', async () => {
  const host = createHost();
  await settle();
  assert.match(text(host.element), /Chapter 1/);
  host.window.dispatchEvent(new Event('hashchange'));
  assert.equal(text(host.element), '');
  // Detached: later events do nothing.
  host.student = 'student-b';
  host.window.dispatchEvent(new Event('focus'));
  host.window.dispatchEvent(new Event('hashchange'));
  await settle();
  assert.equal(text(host.element), '');
  assert.equal(host.counts.listSubjects, 1);
  assert.equal(host.counts.reloads, 0);
});

test('leaving the document destroys the page; a back/forward restore reloads', async () => {
  const host = createHost();
  await settle();
  host.window.dispatchEvent(pageEvent('pagehide', true));
  assert.equal(text(host.element), '');
  host.window.dispatchEvent(pageEvent('pageshow', false));
  assert.equal(host.counts.reloads, 0);
  host.window.dispatchEvent(pageEvent('pageshow', true));
  assert.equal(host.counts.reloads, 1);
  host.window.dispatchEvent(pageEvent('pageshow', true));
  assert.equal(host.counts.reloads, 1, 'once');
});

test('an account switch resets the page and loads again for the new student', async () => {
  const host = createHost();
  await settle();
  host.element.querySelector('button.english-learn__chapter').click();
  await settle();
  assert.match(text(host.element), /Nouns: naming words/);

  // Same student: nothing happens.
  host.window.dispatchEvent(new Event('focus'));
  await settle();
  assert.match(text(host.element), /Nouns: naming words/);
  assert.equal(host.counts.listSubjects, 1);

  host.student = 'student-b';
  host.document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(host.counts.listSubjects, 2);
  assert.doesNotMatch(text(host.element), /Nouns: naming words/);
  assert.match(text(host.element), /Choose a chapter/);
});

test('a hidden tab does not check the session; a signed-out student is removed', async () => {
  const host = createHost();
  await settle();
  host.student = null;
  host.document.visibilityState = 'hidden';
  host.document.dispatchEvent(new Event('visibilitychange'));
  assert.match(text(host.element), /Chapter 1/);
  host.window.dispatchEvent(new Event('storage'));
  assert.equal(text(host.element), '');
  assert.equal(host.counts.reloads, 1, 'the existing route guard decides where to go');
});

// ---------------------------------------------------------------------------
// Video player
// ---------------------------------------------------------------------------

test('provider ID formats match the server projection', () => {
  assert.equal(PROVIDER_ID_PATTERNS.youtube.source, '^[A-Za-z0-9_-]{11}$');
  assert.equal(PROVIDER_ID_PATTERNS.vimeo.source, '^[1-9][0-9]{0,63}$');
  const cases = [
    ['youtube', YT_ID, true],
    ['youtube', 'aB3_x-9ZqL', false],
    ['youtube', 'aB3_x-9ZqLmX', false],
    ['youtube', VIMEO_ID, false],
    ['vimeo', VIMEO_ID, true],
    ['vimeo', '076979871', false],
    ['vimeo', YT_ID, false],
  ];
  for (const [provider, id, ok] of cases) {
    assert.equal(buildEmbedUrl(provider, id) !== null, ok, `${provider} ${id}`);
    assert.equal(videoState({ provider, external_id: id, duration_s: 60 }).status, ok ? 'available' : 'unavailable');
  }
  assert.equal(videoState({ provider: 'vimeo', external_id: 'abcd', duration_s: 60 }).reason, VIDEO_UNAVAILABLE_REASON.INVALID_ID);
  assert.equal(isApprovedEmbedUrl(`https://www.youtube-nocookie.com/embed/${VIMEO_ID}`), false);
  assert.equal(isApprovedEmbedUrl(`https://player.vimeo.com/video/${YT_ID}`), false);
});

test('server-reserved placeholder IDs are blocked in any case', () => {
  for (const id of ['REPLACE_ME', 'replace_me', 'SYNVIDEO0001', 'Synthetic-V1', 'ABC123', 'abc']) {
    assert.equal(isBlockedVideoId(id), true, id);
  }
  assert.equal(videoState({ provider: 'youtube', external_id: 'REPLACE_ME', duration_s: 1 }).reason, VIDEO_UNAVAILABLE_REASON.BLOCKED_ID);
});

function lessonClient(video) {
  const base = createEnglishFixtureClient();
  return {
    ...base,
    getConcept: async (id, options) => ({ ...(await base.getConcept(id, options)), video }),
  };
}

async function openFirstLesson(page) {
  await settle();
  page.element.querySelector('button.english-learn__chapter').click();
  await settle();
  page.element.querySelector('button.english-learn__lesson').click();
  await settle();
}

test('an available video loads nothing until Play, then a sandboxed player', async () => {
  const document = createFakeDocument();
  const page = renderEnglishLearnPage({
    client: lessonClient({ provider: 'youtube', external_id: YT_ID, duration_s: 185 }),
    document,
  });
  document.body.append(page.element);
  await openFirstLesson(page);

  const section = page.element.querySelector('section.english-learn__video');
  assert.equal(section.getAttribute('data-video-state'), 'available');
  assert.equal(document.created.includes('IFRAME'), false);
  assert.doesNotMatch(JSON.stringify(attributeValues(page.element)), /https:|aB3_x-9ZqLm/);
  const play = section.querySelector('button.english-learn__play');
  assert.equal(play.getAttribute('aria-label'), 'Play video: Nouns: naming words (YouTube · 3:05)');
  assert.ok(play.getAttribute('aria-label').startsWith(text(play).replace('▶', '').trim()), 'label contains the visible text');

  play.click();
  const frame = section.querySelector('iframe.english-learn__frame');
  assert.ok(frame);
  assert.equal(section.getAttribute('data-video-state'), 'playing');
  assert.equal(frame.getAttribute('src'), `https://www.youtube-nocookie.com/embed/${YT_ID}?rel=0`);
  assert.equal(frame.getAttribute('sandbox'), 'allow-scripts allow-same-origin allow-presentation');
  assert.equal(frame.getAttribute('sandbox'), VIDEO_FRAME_POLICY.sandbox);
  assert.doesNotMatch(frame.getAttribute('sandbox'), /popups|top-navigation|forms|downloads|modals/);
  assert.equal(frame.getAttribute('allow'), 'encrypted-media; picture-in-picture; fullscreen');
  assert.doesNotMatch(frame.getAttribute('allow'), /autoplay|camera|microphone|geolocation/);
  assert.equal(frame.getAttribute('referrerpolicy'), 'strict-origin-when-cross-origin');
  assert.equal(frame.getAttribute('title'), 'Video lesson from YouTube');
  assert.equal(frame.hasAttribute('srcdoc'), false);

  page.destroy();
  assert.equal(page.element.querySelector('iframe'), null);
});

test('moving to another lesson removes the player', async () => {
  const document = createFakeDocument();
  const page = renderEnglishLearnPage({
    client: lessonClient({ provider: 'vimeo', external_id: VIMEO_ID, duration_s: null }),
    document,
  });
  document.body.append(page.element);
  await openFirstLesson(page);
  page.element.querySelector('button.english-learn__play').click();
  assert.equal(
    page.element.querySelector('iframe').getAttribute('src'),
    `https://player.vimeo.com/video/${VIMEO_ID}?dnt=1`,
  );
  page.element.querySelector('button.english-learn__next').click();
  await settle();
  assert.ok(page.element.querySelector('button.english-learn__play'));
  assert.equal(page.element.querySelector('iframe'), null);
});

test('the fixture lessons offer no Play button', async () => {
  const document = createFakeDocument();
  const page = renderEnglishLearnPage({ client: createEnglishFixtureClient(), document });
  document.body.append(page.element);
  await openFirstLesson(page);
  const section = page.element.querySelector('section.english-learn__video');
  assert.equal(section.getAttribute('data-video-state'), 'unavailable');
  assert.equal(section.querySelector('button'), null);
  assert.doesNotMatch(JSON.stringify([text(page.element), attributeValues(page.element)]), /REPLACE_ME|youtube/i);
});

test('the Learn breadcrumb is a same-document link when given', async () => {
  const document = createFakeDocument();
  const page = renderEnglishLearnPage({ client: createEnglishFixtureClient(), learnHref: '#/student/learn', document });
  await settle();
  page.element.querySelector('button.english-learn__chapter').click();
  await settle();
  const link = page.element.querySelector('a.english-learn__crumb-link');
  assert.equal(link.href, '#/student/learn');
  assert.equal(text(link), 'Learn');
  for (const href of ['javascript:alert(1)', 'https://example.test/', '//evil.test', '#x"y']) {
    assert.throws(() => renderEnglishLearnPage({ client: createEnglishFixtureClient(), learnHref: href, document }), TypeError, href);
  }
});

test('the English client is never built from the live runtime configuration here', () => {
  // The route takes its client from english-fixtures.js only.
  const source = readFileSync(new URL('../src/features/learn/english/english-route.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /createEnglishReadsClient|english-reads\.js|apiBaseUrl/);
  assert.equal(typeof createEnglishReadsClient, 'function');
});

// ---------------------------------------------------------------------------
// Content Security Policy
// ---------------------------------------------------------------------------

test('the app shell CSP allows frames only from this origin and the two players', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/g)];
  assert.equal(metas.length, 1);
  const directives = Object.fromEntries(metas[0][1].split(';').map((part) => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values];
  }));
  assert.deepEqual(directives['frame-src'], ["'self'", 'https://www.youtube-nocookie.com', 'https://player.vimeo.com']);
  assert.deepEqual(directives['object-src'], ["'none'"]);
  assert.deepEqual(directives['base-uri'], ["'self'"]);
  // The CSP comes before every script and stylesheet it governs.
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'));
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link'));
});

// ---------------------------------------------------------------------------
// Phase 9.1: header subject and a way out of access-denied screens
// ---------------------------------------------------------------------------

test('the English route header shows English, other routes keep the journey pickers', () => {
  const route = resolveRoute(ENGLISH_PATH, appRoutes);
  assert.deepEqual(route.headerSubject, { name: 'English', emoji: '📖' });
  for (const route of appRoutes.filter((item) => item.path !== ENGLISH_PATH)) {
    assert.equal(route.headerSubject, undefined, route.path);
  }
  const layout = readFileSync(new URL('../src/shared/layouts/student-layout.js', import.meta.url), 'utf8');
  assert.match(layout, /: fixedSubject \? createFixedSubject\(fixedSubject\) : createLearningSelectors\(\);/);
  assert.match(layout, /createStudentHeader\(headerMode, activePage\.headerSubject\)/);
});

async function errorScreen(scenario, options = {}) {
  const document = createFakeDocument();
  const page = renderEnglishLearnPage({ client: createEnglishFixtureClient({ scenario }), document, ...options });
  await settle();
  return page.element.querySelector('section.english-learn__error');
}

test('access-denied screens offer Back to Learn and no Sign in action', async () => {
  for (const [scenario, kind] of [
    ['consentRequired', 'consent_required'],
    ['suspended', 'account_suspended'],
    ['restricted', 'restricted'],
    ['signedOut', 'sign_in_required'],
  ]) {
    const panel = await errorScreen(scenario, { learnHref: '#/student/learn' });
    assert.equal(panel.getAttribute('data-error'), kind);
    const back = panel.querySelector('a.english-learn__back');
    assert.ok(back, scenario);
    assert.equal(back.href, '#/student/learn');
    assert.equal(text(back), 'Back to Learn');
    assert.equal(panel.querySelector('button.english-learn__sign-in'), null, scenario);
    assert.equal(panel.querySelector('button.english-learn__retry'), null, scenario);
  }
});

test('other failures keep their own actions and no Back to Learn link', async () => {
  const transient = await errorScreen('unavailable', { learnHref: '#/student/learn' });
  assert.ok(transient.querySelector('button.english-learn__retry'));
  assert.equal(transient.querySelector('a.english-learn__back'), null);
  // Without a learnHref (no host), no link is invented.
  const denied = await errorScreen('restricted');
  assert.equal(denied.querySelector('a.english-learn__back'), null);
});

test('link actions keep white text over the student theme link colour', () => {
  const css = readFileSync(new URL('../src/features/learn/learn.css', import.meta.url), 'utf8');
  const theme = readFileSync(new URL('../src/shared/styles/student-theme.css', import.meta.url), 'utf8');
  // The theme rule this must beat: .app-shell--student a (0,1,1).
  assert.match(theme, /\.app-shell--student a \{\s*color: inherit;/);
  // Ours is (0,2,1) and sets white explicitly.
  assert.match(css, /\.english-learn a\.learn-error__retry,\s*\.english-learn \.english-learn__back \{[^}]*color: #fff;/);
});
