import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createEnglishReadsClient } from '../src/services/api/english-reads.js';
import { renderEnglishLearnPage } from '../src/features/learn/english/english-learn-page.js';
import { attributeValues, createFakeDocument, text } from './helpers/fake-dom.mjs';

// Synthetic API-01 snapshots, loaded in tests only.
const fixtures = JSON.parse(readFileSync(
  new URL('../../../backend/docs/integration/english-read-fixtures.json', import.meta.url),
  'utf8',
));
const clone = (value) => structuredClone(value);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SUBJECT_ID = fixtures.subjects.subjects[0].id;
const CHAPTER_ID = fixtures.chapter.chapter.id;
const OTHER_CHAPTER_ID = fixtures.otherChapter.chapter.id;
const CONCEPT_ID = fixtures.lesson.id;
const API = 'https://api.example.test/api/v1';
const PATHS = {
  subjects: '/curriculum/subjects',
  chapters: (subject) => `/curriculum/subjects/${subject}/chapters`,
  concepts: (chapter) => `/learn/chapters/${chapter}/concepts`,
  concept: (concept) => `/learn/concepts/${concept}`,
};

// No test may reach the network: the real client only gets the fake fetch below.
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

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Builds the page around the REAL english-reads.js client with a fake fetch.
 * routes[path] is a body, { status, body }, a Response factory, or a gate
 * created with gate() to hold the response until the test releases it.
 */
function setup(routes = {}, options = {}) {
  const document = createFakeDocument();
  const calls = [];
  const fetch = async (url, init) => {
    const path = url.slice(API.length);
    const call = { path, signal: init.signal };
    calls.push(call);
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const route = routes[path];
    if (route === undefined) throw new Error(`No route for ${path}`);
    const answer = (value) => {
      if (typeof value === 'function') return value();
      if (value && typeof value === 'object' && 'status' in value && 'body' in value) {
        return json(value.body, value.status);
      }
      return json(value);
    };
    if (route?.isGate) {
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        route.waiters.push(() => resolve(answer(route.value)));
      });
    }
    return answer(route);
  };
  const client = createEnglishReadsClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: () => 'test-token',
    fetch,
  });
  const page = renderEnglishLearnPage({ client, document, ...options });
  document.body.append(page.element);
  return { page, root: page.element, calls, document, routes };
}

function gate(value) {
  return {
    isGate: true,
    value,
    waiters: [],
    release() {
      for (const resolve of this.waiters.splice(0)) resolve();
    },
  };
}

const baseRoutes = () => ({
  [PATHS.subjects]: fixtures.subjects,
  [PATHS.chapters(SUBJECT_ID)]: fixtures.chapters,
  [PATHS.concepts(CHAPTER_ID)]: fixtures.chapter,
  [PATHS.concept(CONCEPT_ID)]: fixtures.lesson,
});

function find(root, selector) {
  const node = root.querySelector(selector);
  assert.ok(node, `expected ${selector}`);
  return node;
}

async function openFirstChapter(context) {
  await settle();
  find(context.root, 'button.english-learn__chapter').click();
  await settle();
}

async function openFirstLesson(context) {
  await openFirstChapter(context);
  find(context.root, 'button.english-learn__lesson').click();
  await settle();
}

/** A synthetic three-lesson chapter, for navigation. */
function threeLessonRoutes() {
  const chapterId = id(50);
  const lessonIds = [id(51), id(52), id(53)];
  const chapters = clone(fixtures.chapters);
  chapters.chapters[0].id = chapterId;
  const list = {
    chapter: { id: chapterId, order_no: 1 },
    concepts: lessonIds.map((lessonId, index) => ({
      id: lessonId, order_no: index + 1, title_en: `Lesson title ${index + 1}`, est_minutes: 5,
    })),
  };
  const routes = {
    [PATHS.subjects]: fixtures.subjects,
    [PATHS.chapters(SUBJECT_ID)]: chapters,
    [PATHS.concepts(chapterId)]: list,
  };
  lessonIds.forEach((lessonId, index) => {
    const lesson = clone(fixtures.lesson);
    lesson.id = lessonId;
    lesson.order_no = index + 1;
    lesson.title_en = `Lesson title ${index + 1}`;
    routes[PATHS.concept(lessonId)] = lesson;
  });
  return { routes, lessonIds };
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

test('the page requires an injected client and a valid sign-in callback', () => {
  const document = createFakeDocument();
  assert.throws(() => renderEnglishLearnPage({ document }), { name: 'TypeError' });
  assert.throws(() => renderEnglishLearnPage({ document, client: { listSubjects() {} } }), { name: 'TypeError' });
  const client = { listSubjects() {}, listChapters() {}, listChapterConcepts() {}, getConcept() {} };
  assert.throws(() => renderEnglishLearnPage({ document, client, onSignInRequired: 'x' }), { name: 'TypeError' });
});

// ---------------------------------------------------------------------------
// Landing and chapter list
// ---------------------------------------------------------------------------

test('the landing shows loading, then the English chapter list', async () => {
  const context = setup(baseRoutes());
  assert.match(text(context.root), /Loading English lessons/);
  await settle();
  assert.deepEqual(context.calls.map((call) => call.path), [PATHS.subjects, PATHS.chapters(SUBJECT_ID)]);
  const card = find(context.root, 'button.english-learn__chapter');
  assert.deepEqual(card.children.map(text), ['Chapter 1', '1 lesson']);
  assert.equal(text(find(context.root, 'h1')), 'English');
  assert.equal(text(find(context.root, 'p.learn-page__eyebrow')), 'LEARN');
  // No breadcrumb on the landing screen.
  assert.equal(context.root.querySelector('nav.learn-breadcrumb'), null);
  assert.doesNotMatch(text(find(context.root, 'div.learn-page__content')), /Loading/);
});

test('subject and chapter empty states are distinct', async () => {
  const cases = [
    [{ [PATHS.subjects]: fixtures.noSubjects }, 'no_subjects', [PATHS.subjects]],
    [{
      [PATHS.subjects]: { subjects: [{ id: id(90), code: 'mathematics', name_en: 'Mathematics', icon: null }] },
    }, 'no_english_subject', [PATHS.subjects]],
    [{
      [PATHS.subjects]: fixtures.subjects,
      [PATHS.chapters(SUBJECT_ID)]: fixtures.noChapters,
    }, 'no_chapters', [PATHS.subjects, PATHS.chapters(SUBJECT_ID)]],
  ];
  for (const [routes, kind, paths] of cases) {
    const context = setup(routes);
    await settle();
    assert.ok(context.root.querySelector(`section[data-empty="${kind}"]`), kind);
    assert.deepEqual(context.calls.map((call) => call.path), paths, kind);
    assert.equal(context.root.querySelector('button.english-learn__restart'), null, kind);
  }
});

// ---------------------------------------------------------------------------
// Lesson list
// ---------------------------------------------------------------------------

test('a chapter shows its lessons in order with position and minutes', async () => {
  const context = setup(baseRoutes());
  await openFirstChapter(context);
  assert.equal(context.calls.at(-1).path, PATHS.concepts(CHAPTER_ID));
  assert.deepEqual(find(context.root, 'button.english-learn__lesson').children.map(text),
    ['Identifying Subjects and Predicates', 'Lesson 1 of 1 · 10 min']);
  assert.equal(text(find(context.root, 'h2')), 'Chapter 1');
  // Learn / All chapters / Chapter 1: only "All chapters" is a link, the chapter is current.
  assert.deepEqual(context.root.querySelectorAll('li.english-learn__crumb').map(text), ['Learn', '/All chapters', '/Chapter 1']);
  assert.deepEqual(context.root.querySelectorAll('button.learn-breadcrumb__link').map(text), ['All chapters']);
  assert.equal(text(find(context.root, '[aria-current="page"]')), 'Chapter 1');
});

test('null lesson titles get numbered labels', async () => {
  const context = setup({ ...baseRoutes(), [PATHS.concepts(CHAPTER_ID)]: fixtures.nullableChapter });
  await openFirstChapter(context);
  assert.deepEqual(find(context.root, 'button.english-learn__lesson').children.map(text),
    ['Lesson 1', 'Lesson 1 of 1 · 10 min']);
});

test('an empty chapter has its own state and can go back to chapters', async () => {
  const context = setup({ ...baseRoutes(), [PATHS.concepts(CHAPTER_ID)]: fixtures.empty });
  await openFirstChapter(context);
  assert.ok(find(context.root, 'section[data-empty="no_concepts"]'));
  find(context.root, 'button.english-learn__restart').click();
  await settle();
  assert.ok(find(context.root, 'button.english-learn__chapter'));
  assert.equal(context.calls.filter((call) => call.path === PATHS.subjects).length, 2);
});

// ---------------------------------------------------------------------------
// Lesson detail
// ---------------------------------------------------------------------------

test('a lesson shows title, summary, key points and read-only questions', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  const detail = find(context.root, 'article.english-learn__detail');
  assert.equal(text(find(detail, 'h2')), 'Identifying Subjects and Predicates');
  assert.equal(text(find(detail, 'p.learn-page__eyebrow')), 'Lesson 1 of 1 · Chapter 1 · 10 min');
  assert.equal(text(find(detail, 'p.learn-lesson__description')), fixtures.lesson.summary_en);
  assert.equal(find(detail, 'ul.learn-key-points').children.length, 4);

  const questions = find(detail, 'section.english-learn__questions');
  const items = questions.querySelectorAll('li.english-learn__question');
  assert.equal(items.length, 5);
  assert.equal(text(find(items[0], 'p.english-learn__prompt')), fixtures.lesson.questions[0].prompt);
  assert.deepEqual(
    items[0].querySelectorAll('li.english-learn__option').map(text),
    ['A. kite', 'B. The red kite', 'C. soared high', 'D. The red'],
  );
});

test('questions have no inputs, selection, scoring or correctness indicators', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  const questions = find(context.root, 'section.english-learn__questions');
  for (const tag of ['button', 'input', 'select', 'textarea', 'form', 'label']) {
    assert.equal(questions.querySelectorAll(tag).length, 0, tag);
  }
  for (const tag of ['INPUT', 'SELECT', 'TEXTAREA', 'FORM', 'IFRAME', 'VIDEO', 'SCRIPT']) {
    assert.equal(context.document.created.includes(tag), false, tag);
  }
  assert.doesNotMatch(text(questions), /correct|incorrect|score|submit|check answer|✓|✔/i);
});

test('the fixture video is reported unavailable and never embedded', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  const video = find(context.root, 'section.english-learn__video');
  assert.equal(video.getAttribute('data-video-state'), 'unavailable');
  assert.match(text(video), /not available/);
  assert.doesNotMatch(JSON.stringify([text(context.root), attributeValues(context.root)]), /DEMO_VIDEO1|youtube|vimeo/i);
});

test('an available video is announced without an iframe or embed URL', async () => {
  const lesson = clone(fixtures.lesson);
  lesson.video = { provider: 'youtube', external_id: 'aB3_x-9ZqLm', duration_s: 180 };
  const context = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: lesson });
  await openFirstLesson(context);
  const video = find(context.root, 'section.english-learn__video');
  assert.equal(video.getAttribute('data-video-state'), 'available');
  assert.match(text(video), /YouTube · 3:00/);
  assert.equal(context.document.created.includes('IFRAME'), false);
  assert.doesNotMatch(JSON.stringify([text(context.root), attributeValues(context.root)]), /aB3_x-9ZqLm|https:/);
});

test('nullable lesson fields fall back or stay hidden', async () => {
  const context = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: fixtures.nullableLesson });
  await openFirstLesson(context);
  const detail = find(context.root, 'article.english-learn__detail');
  assert.equal(text(find(detail, 'h2')), 'Lesson 1');
  assert.equal(detail.querySelector('p.learn-lesson__description'), null);
});

test('a lesson without key points or questions shows its empty state', async () => {
  const context = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: fixtures.emptyChildren });
  await openFirstLesson(context);
  const detail = find(context.root, 'article.english-learn__detail');
  assert.ok(find(detail, 'section[data-empty="no_lesson_details"]'));
  assert.equal(detail.querySelector('section.english-learn__questions'), null);
  assert.equal(detail.querySelector('button.english-learn__restart'), null);
  assert.ok(find(detail, 'button.english-learn__all'));
});

test('the selected chapter decides the lesson position', async () => {
  // Chapter 2 holds the concept at mapping position 3; the detail body says 1.
  const chapters = clone(fixtures.chapters);
  chapters.chapters[0] = { ...chapters.chapters[0], id: OTHER_CHAPTER_ID, order_no: 2 };
  const lesson = { ...clone(fixtures.lesson), title_en: null };
  const context = setup({
    [PATHS.subjects]: fixtures.subjects,
    [PATHS.chapters(SUBJECT_ID)]: chapters,
    [PATHS.concepts(OTHER_CHAPTER_ID)]: { ...clone(fixtures.otherChapter), concepts: [{ ...fixtures.otherChapter.concepts[0], title_en: null }] },
    [PATHS.concept(CONCEPT_ID)]: lesson,
  });
  await openFirstLesson(context);
  const detail = find(context.root, 'article.english-learn__detail');
  assert.equal(text(find(detail, 'h2')), 'Lesson 3');
  assert.equal(text(find(detail, 'p.learn-page__eyebrow')), 'Lesson 1 of 1 · Chapter 2 · 10 min');
});

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

test('previous and next follow the selected chapter and drop the old lesson', async () => {
  const { routes, lessonIds } = threeLessonRoutes();
  const context = setup(routes);
  await openFirstChapter(context);
  context.root.querySelectorAll('button.english-learn__lesson')[1].click();
  await settle();
  assert.equal(text(find(context.root, 'h2')), 'Lesson title 2');
  assert.equal(find(context.root, 'button.english-learn__previous').getAttribute('aria-label'), 'Previous lesson: Lesson title 1');
  assert.equal(find(context.root, 'button.english-learn__next').getAttribute('aria-label'), 'Next lesson: Lesson title 3');
  assert.equal(text(find(find(context.root, 'button.english-learn__previous'), 'span.english-learn__nav-label')), 'Lesson title 1');

  routes[PATHS.concept(lessonIds[2])] = gate(routes[PATHS.concept(lessonIds[2])]);
  find(context.root, 'button.english-learn__next').click();
  await settle();
  // While the next lesson loads, nothing of lesson 2 remains on screen.
  assert.equal(context.root.querySelector('article.english-learn__detail'), null);
  assert.match(text(context.root), /Loading English lessons/);
  routes[PATHS.concept(lessonIds[2])].release();
  await settle();
  assert.equal(text(find(context.root, 'h2')), 'Lesson title 3');
  assert.equal(context.root.querySelector('button.english-learn__next'), null);
  assert.ok(find(context.root, 'button.english-learn__previous'));
});

test('the first lesson has no previous; "All lessons" and breadcrumbs go back', async () => {
  const { routes } = threeLessonRoutes();
  const context = setup(routes);
  await openFirstChapter(context);
  find(context.root, 'button.english-learn__lesson').click();
  await settle();
  assert.equal(context.root.querySelector('button.english-learn__previous'), null);
  assert.deepEqual(
    context.root.querySelectorAll('button.learn-breadcrumb__link').map(text),
    ['All chapters', 'Chapter 1'],
  );
  assert.equal(text(find(context.root, '[aria-current="page"]')), 'Lesson 1');
  find(context.root, 'button.english-learn__all').click();
  await settle();
  assert.equal(context.root.querySelectorAll('button.english-learn__lesson').length, 3);
  find(context.root, 'button.learn-breadcrumb__link').click();
  await settle();
  assert.ok(find(context.root, 'button.english-learn__chapter'));
});

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const ERROR_STATUS = {
  401: 401, invalid: 401, anonymous: 403, profile: 403, suspended: 403, role: 403,
  unlinked: 403, 403: 403, 404: 404, subject: 404, route: 404, method: 405,
  oversize: 413, 422: 422, chapterId: 422, conceptId: 422, 500: 500, 503: 503,
  authConfig: 503, authProvider: 503,
};

// fixture → [UI state, retry button, restart button]
const EXPECTED = {
  401: ['sign_in_required', false, false],
  invalid: ['sign_in_required', false, false],
  anonymous: ['restricted', false, false],
  profile: ['restricted', false, false],
  suspended: ['account_suspended', false, false],
  role: ['restricted', false, false],
  unlinked: ['restricted', false, false],
  403: ['consent_required', false, false],
  404: ['unavailable', false, true],
  subject: ['unavailable', false, true],
  route: ['unavailable', false, true],
  method: ['failed', false, false],
  oversize: ['failed', false, false],
  422: ['invalid_link', false, true],
  chapterId: ['invalid_link', false, true],
  conceptId: ['invalid_link', false, true],
  500: ['temporarily_unavailable', true, false],
  503: ['service_unavailable', false, false],
  authConfig: ['temporarily_unavailable', true, false],
  authProvider: ['temporarily_unavailable', true, false],
};

test('all 20 error fixtures are covered on the page', () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), Object.keys(fixtures.errors).sort());
});

for (const [name, [kind, retry, restart]] of Object.entries(EXPECTED)) {
  test(`lesson error ${name} shows ${kind} without server text`, async () => {
    const context = setup({
      ...baseRoutes(),
      [PATHS.concept(CONCEPT_ID)]: { status: ERROR_STATUS[name], body: fixtures.errors[name] },
    });
    await openFirstLesson(context);
    const panel = find(context.root, 'section.english-learn__error');
    assert.equal(panel.getAttribute('role'), 'alert');
    assert.equal(panel.getAttribute('data-error'), kind);
    assert.equal(Boolean(panel.querySelector('button.english-learn__retry')), retry);
    assert.equal(Boolean(panel.querySelector('button.english-learn__restart')), restart);
    assert.equal(panel.querySelector('button.english-learn__sign-in'), null);
    assert.equal(context.root.querySelector('article.english-learn__detail'), null);
    assert.doesNotMatch(text(context.root), new RegExp(fixtures.errors[name].error.message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(text(context.root), /authentication_required|consent_required|not_found|internal_error|path\./);
  });
}

test('access-loss errors drop all learner data, other errors keep the path', async () => {
  const lost = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: 403, body: fixtures.errors['403'] } });
  await openFirstLesson(lost);
  // Back to the landing state: no breadcrumb, nothing of the chapter or lesson left.
  assert.equal(lost.root.querySelector('nav.learn-breadcrumb'), null);
  assert.doesNotMatch(text(lost.root), /Chapter 1|Identifying/);

  const missing = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: 404, body: fixtures.errors['404'] } });
  await openFirstLesson(missing);
  assert.deepEqual(missing.root.querySelectorAll('button.learn-breadcrumb__link').map(text), ['All chapters', 'Chapter 1']);
});

test('401 offers sign-in only when the host provides it', async () => {
  let signIns = 0;
  const context = setup(
    { ...baseRoutes(), [PATHS.subjects]: { status: 401, body: fixtures.errors['401'] } },
    { onSignInRequired: () => { signIns += 1; } },
  );
  await settle();
  find(context.root, 'button.english-learn__sign-in').click();
  assert.equal(signIns, 1);
});

test('errors while loading chapters and lesson lists use the same states', async () => {
  const chapters = setup({ ...baseRoutes(), [PATHS.chapters(SUBJECT_ID)]: { status: 404, body: fixtures.errors.subject } });
  await settle();
  assert.equal(find(chapters.root, 'section.english-learn__error').getAttribute('data-error'), 'unavailable');

  const list = setup({ ...baseRoutes(), [PATHS.concepts(CHAPTER_ID)]: { status: 500, body: fixtures.errors['500'] } });
  await openFirstChapter(list);
  assert.equal(find(list.root, 'section.english-learn__error').getAttribute('data-error'), 'temporarily_unavailable');
});

test('network failures retry a bounded number of times', async () => {
  let failures = 3;
  const context = setup({
    ...baseRoutes(),
    [PATHS.subjects]: () => {
      if (failures > 0) {
        failures -= 1;
        throw new TypeError('Failed to fetch');
      }
      return json(fixtures.subjects);
    },
  });
  await settle();
  assert.equal(find(context.root, 'section.english-learn__error').getAttribute('data-error'), 'offline');
  find(context.root, 'button.english-learn__retry').click();
  await settle();
  find(context.root, 'button.english-learn__retry').click();
  await settle();
  // Two retries used: no third offer.
  assert.equal(context.root.querySelector('button.english-learn__retry'), null);
  assert.equal(context.calls.filter((call) => call.path === PATHS.subjects).length, 3);
});

test('once retries are used up the error stops asking to try again', async () => {
  const context = setup({
    ...baseRoutes(),
    [PATHS.subjects]: () => json(fixtures.errors['500'], 500),
  });
  await settle();
  // The panel is heading, message, then actions.
  const message = () => text(find(context.root, 'section.english-learn__error').children[1]);
  assert.equal(message(), 'English lessons could not load. Please try again.');
  find(context.root, 'button.english-learn__retry').click();
  await settle();
  assert.equal(message(), 'English lessons could not load. Please try again.');
  find(context.root, 'button.english-learn__retry').click();
  await settle();
  assert.equal(context.root.querySelector('button.english-learn__retry'), null);
  assert.equal(message(), 'English lessons still could not load. Please try again later.');
  // Errors that never offered a retry keep their own message.
  const final = setup({ ...baseRoutes(), [PATHS.subjects]: { status: 503, body: fixtures.errors['503'] } });
  await settle();
  assert.equal(text(find(final.root, 'section.english-learn__error').children[1]), 'English lessons are not available right now. Please try again later.');
});

test('a retry that succeeds shows the content', async () => {
  let failed = false;
  const context = setup({
    ...baseRoutes(),
    [PATHS.subjects]: () => {
      if (!failed) {
        failed = true;
        return json(fixtures.errors['500'], 500);
      }
      return json(fixtures.subjects);
    },
  });
  await settle();
  find(context.root, 'button.english-learn__retry').click();
  await settle();
  assert.ok(find(context.root, 'button.english-learn__chapter'));
  assert.equal(context.root.querySelector('section.english-learn__error'), null);
});

test('malformed responses fail without retry or fallback content', async () => {
  const lesson = clone(fixtures.lesson);
  lesson.questions[0].options[0].is_correct = true;
  const context = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: lesson });
  await openFirstLesson(context);
  assert.equal(find(context.root, 'section.english-learn__error').getAttribute('data-error'), 'failed');
  assert.equal(context.root.querySelector('button.english-learn__retry'), null);
  assert.doesNotMatch(text(context.root), /kite/);
});

// ---------------------------------------------------------------------------
// Cancellation, stale responses and lifecycle
// ---------------------------------------------------------------------------

test('leaving a loading lesson aborts it and its late response is ignored', async () => {
  const routes = baseRoutes();
  routes[PATHS.concept(CONCEPT_ID)] = gate(fixtures.lesson);
  const context = setup(routes);
  await openFirstChapter(context);
  find(context.root, 'button.english-learn__lesson').click();
  await settle();
  const lessonCall = context.calls.at(-1);
  assert.equal(lessonCall.path, PATHS.concept(CONCEPT_ID));

  // Back to the chapter's list while the lesson is still loading.
  context.root.querySelectorAll('button.learn-breadcrumb__link')[1].click();
  await settle();
  assert.equal(lessonCall.signal.aborted, true);
  routes[PATHS.concept(CONCEPT_ID)].release();
  await settle();
  assert.equal(context.root.querySelector('article.english-learn__detail'), null);
  assert.ok(find(context.root, 'button.english-learn__lesson'));
});

test('a slower earlier response never overwrites a newer screen', async () => {
  const { routes, lessonIds } = threeLessonRoutes();
  routes[PATHS.concept(lessonIds[0])] = gate(routes[PATHS.concept(lessonIds[0])]);
  const context = setup(routes);
  await openFirstChapter(context);
  const cards = context.root.querySelectorAll('button.english-learn__lesson');
  cards[0].click();
  cards[2].click();
  await settle();
  assert.equal(text(find(context.root, 'h2')), 'Lesson title 3');
  routes[PATHS.concept(lessonIds[0])].release();
  await settle();
  assert.equal(text(find(context.root, 'h2')), 'Lesson title 3');
});

test('destroy aborts requests, clears the page and ignores old buttons', async () => {
  const routes = baseRoutes();
  routes[PATHS.concept(CONCEPT_ID)] = gate(fixtures.lesson);
  const context = setup(routes);
  await openFirstChapter(context);
  const card = find(context.root, 'button.english-learn__lesson');
  card.click();
  await settle();
  const pending = context.calls.at(-1);
  context.page.destroy();
  assert.equal(pending.signal.aborted, true);
  assert.equal(text(context.root), '');
  routes[PATHS.concept(CONCEPT_ID)].release();
  const before = context.calls.length;
  card.click();
  await settle();
  assert.equal(text(context.root), '');
  assert.equal(context.calls.length, before);
  context.page.destroy();
  context.page.reset();
  assert.equal(context.calls.length, before);
});

test('reset drops the lesson and rediscovers from the subject list', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  assert.ok(find(context.root, 'article.english-learn__detail'));
  const subjectCalls = context.calls.filter((call) => call.path === PATHS.subjects).length;
  context.page.reset();
  assert.equal(context.root.querySelector('article.english-learn__detail'), null);
  await settle();
  assert.equal(context.calls.filter((call) => call.path === PATHS.subjects).length, subjectCalls + 1);
  assert.ok(find(context.root, 'button.english-learn__chapter'));
  assert.equal(context.root.querySelector('nav.learn-breadcrumb'), null);
});

test('every read passes an abort signal to the client', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  assert.equal(context.calls.length, 4);
  for (const call of context.calls) assert.ok(call.signal instanceof AbortSignal, call.path);
});

// ---------------------------------------------------------------------------
// Accessibility: focus, status, busy state, labels
// ---------------------------------------------------------------------------

test('the first render never moves focus', async () => {
  const context = setup(baseRoutes());
  await settle();
  assert.ok(find(context.root, 'button.english-learn__chapter'));
  assert.equal(context.document.activeElement, context.document.body);
});

test('a reset never moves focus either', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  assert.equal(context.document.activeElement.tagName, 'H2');
  context.page.reset();
  await settle();
  // The old heading was removed (focus falls back to body, as in a browser)
  // and the new landing heading is not focused by a programmatic reset.
  assert.equal(context.document.activeElement, context.document.body);
});

test('each screen change the student starts focuses the new screen heading', async () => {
  const { routes } = threeLessonRoutes();
  const context = setup(routes);
  await settle();
  const expectFocus = (label) => {
    const active = context.document.activeElement;
    assert.equal(active.tagName, 'H2', label);
    assert.equal(active.tabIndex, -1, label);
    assert.ok(active.classes.includes('english-learn__heading'), label);
    assert.ok(active.isConnected, label);
    return text(active);
  };
  find(context.root, 'button.english-learn__chapter').click();
  await settle();
  assert.equal(expectFocus('chapter'), 'Chapter 1');
  context.root.querySelectorAll('button.english-learn__lesson')[1].click();
  await settle();
  assert.equal(expectFocus('lesson'), 'Lesson title 2');
  find(context.root, 'button.english-learn__next').click();
  await settle();
  assert.equal(expectFocus('next'), 'Lesson title 3');
  find(context.root, 'button.english-learn__all').click();
  await settle();
  assert.equal(expectFocus('all lessons'), 'Chapter 1');
  find(context.root, 'button.learn-breadcrumb__link').click();
  await settle();
  assert.equal(expectFocus('all chapters'), 'Choose a chapter');
});

test('errors and empty screens reached by the student focus their heading', async () => {
  const failing = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: 500, body: fixtures.errors['500'] } });
  await openFirstLesson(failing);
  assert.equal(text(failing.document.activeElement), 'Lessons are taking a break');
  find(failing.root, 'button.english-learn__retry').click();
  await settle();
  assert.equal(text(failing.document.activeElement), 'Lessons are taking a break');

  const empty = setup({ ...baseRoutes(), [PATHS.concepts(CHAPTER_ID)]: fixtures.empty });
  await openFirstChapter(empty);
  assert.equal(text(empty.document.activeElement), 'No lessons in this chapter yet');
});

test('only screen headings are script-focusable and none are in the tab order', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  const headings = context.root.querySelectorAll('h2');
  assert.equal(headings.length, 1);
  assert.equal(headings[0].tabIndex, -1);
  for (const node of context.root.querySelectorAll('h1')) assert.equal(node.tabIndex, undefined);
  for (const node of context.root.querySelectorAll('h3')) assert.equal(node.tabIndex, undefined);
});

test('one visually hidden status line announces each screen', async () => {
  const { routes } = threeLessonRoutes();
  routes[PATHS.subjects] = gate(fixtures.subjects);
  const context = setup(routes);
  const statuses = context.root.querySelectorAll('[role="status"]');
  assert.equal(statuses.length, 1);
  const [status] = statuses;
  assert.ok(status.classes.includes('ds-visually-hidden'));
  assert.equal(text(status), 'Loading English lessons…');
  await settle();
  routes[PATHS.subjects].release();
  await settle();
  assert.equal(text(status), 'English: 1 chapter');
  find(context.root, 'button.english-learn__chapter').click();
  await settle();
  assert.equal(text(status), 'Chapter 1: 3 lessons');
  context.root.querySelectorAll('button.english-learn__lesson')[1].click();
  await settle();
  assert.equal(text(status), 'Lesson 2 of 3: Lesson title 2');
});

test('empty screens are announced and errors are left to the alert', async () => {
  const empty = setup({ [PATHS.subjects]: fixtures.noSubjects });
  await settle();
  assert.equal(text(find(empty.root, '[role="status"]')), 'No subjects yet');

  const failing = setup({ [PATHS.subjects]: { status: 403, body: fixtures.errors['403'] } });
  await settle();
  assert.equal(text(find(failing.root, '[role="status"]')), '');
  const alerts = failing.root.querySelectorAll('[role="alert"]');
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].classes.includes('english-learn__error'));
});

test('no aria-live region wraps the content, and aria-busy follows each read', async () => {
  const routes = baseRoutes();
  routes[PATHS.concept(CONCEPT_ID)] = gate(fixtures.lesson);
  const context = setup(routes);
  const content = find(context.root, 'div.learn-page__content');
  assert.equal(context.root.querySelectorAll('[aria-live]').length, 0);
  assert.equal(content.getAttribute('aria-busy'), 'true');
  await settle();
  assert.equal(content.getAttribute('aria-busy'), 'false');
  find(context.root, 'button.english-learn__chapter').click();
  assert.equal(content.getAttribute('aria-busy'), 'true');
  await settle();
  find(context.root, 'button.english-learn__lesson').click();
  await settle();
  assert.equal(content.getAttribute('aria-busy'), 'true');
  routes[PATHS.concept(CONCEPT_ID)].release();
  await settle();
  assert.equal(content.getAttribute('aria-busy'), 'false');

  const failing = setup({ [PATHS.subjects]: { status: 500, body: fixtures.errors['500'] } });
  await settle();
  assert.equal(find(failing.root, 'div.learn-page__content').getAttribute('aria-busy'), 'false');
});

test('navigation arrows are hidden from screen readers', async () => {
  const { routes } = threeLessonRoutes();
  const context = setup(routes);
  await openFirstChapter(context);
  context.root.querySelectorAll('button.english-learn__lesson')[1].click();
  await settle();
  const arrows = context.root.querySelectorAll('span.english-learn__arrow');
  assert.deepEqual(arrows.map(text), ['←', '→']);
  for (const arrow of arrows) assert.equal(arrow.getAttribute('aria-hidden'), 'true');
  for (const separator of context.root.querySelectorAll('span.learn-breadcrumb__separator')) {
    assert.equal(separator.getAttribute('aria-hidden'), 'true');
  }
  // Every button has a name a screen reader can say without the arrows.
  for (const node of context.root.querySelectorAll('button')) {
    const name = node.getAttribute('aria-label') ?? text(node);
    assert.ok(name.length > 0);
    assert.doesNotMatch(name, /[←→]/);
  }
});

test('the breadcrumb is an ordered list with exactly one current item', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  const nav = find(context.root, 'nav.english-learn__breadcrumb');
  assert.equal(nav.getAttribute('aria-label'), 'Breadcrumb');
  assert.equal(find(nav, 'ol.english-learn__crumbs').getAttribute('role'), 'list');
  assert.deepEqual(nav.querySelectorAll('li').map(text), ['Learn', '/All chapters', '/Chapter 1', '/Lesson 1']);
  const current = nav.querySelectorAll('[aria-current="page"]');
  assert.equal(current.length, 1);
  assert.equal(text(current[0]), 'Lesson 1');
  // "Learn" is plain text until the page is connected to the Learn tab.
  assert.equal(text(find(nav, 'span.english-learn__crumb-text')), 'Learn');
});

test('question and option lists keep list semantics without bullets', async () => {
  const context = setup(baseRoutes());
  await openFirstLesson(context);
  assert.equal(find(context.root, 'ol.english-learn__question-list').getAttribute('role'), 'list');
  for (const list of context.root.querySelectorAll('ul.english-learn__options')) {
    assert.equal(list.getAttribute('role'), 'list');
  }
  assert.deepEqual(
    context.root.querySelectorAll('p.english-learn__question-number').map(text),
    ['Question 1', 'Question 2', 'Question 3', 'Question 4', 'Question 5'],
  );
});

test('lastLoad is cleared when access is lost and when the page is destroyed', async () => {
  const retryable = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: 500, body: fixtures.errors['500'] } });
  await openFirstLesson(retryable);
  assert.equal(retryable.page.hasPendingRetry(), true);
  retryable.page.destroy();
  assert.equal(retryable.page.hasPendingRetry(), false);

  for (const name of ['401', '403', 'suspended', 'role']) {
    const lost = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: ERROR_STATUS[name], body: fixtures.errors[name] } });
    await openFirstLesson(lost);
    assert.equal(lost.page.hasPendingRetry(), false, name);
  }

  const missing = setup({ ...baseRoutes(), [PATHS.concept(CONCEPT_ID)]: { status: 404, body: fixtures.errors['404'] } });
  await openFirstLesson(missing);
  // A hidden lesson is not an access loss: the read stays (never offered as a retry).
  assert.equal(missing.page.hasPendingRetry(), true);
  assert.equal(missing.root.querySelector('button.english-learn__retry'), null);
});

test('destroy also clears the status line and busy state', async () => {
  const routes = baseRoutes();
  routes[PATHS.subjects] = gate(fixtures.subjects);
  const context = setup(routes);
  context.page.destroy();
  assert.equal(text(find(context.root, '[role="status"]')), '');
  assert.equal(find(context.root, 'div.learn-page__content').getAttribute('aria-busy'), 'false');
});

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const learnCss = readFileSync(new URL('../src/features/learn/learn.css', import.meta.url), 'utf8');
const englishCss = learnCss.slice(learnCss.indexOf('/* ---------- English lessons'));

function selectorsOf(css) {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)]
    .flatMap(([, selectors]) => selectors.split(',').map((selector) => selector.trim()))
    .filter(Boolean);
}

function rule(selector) {
  const pattern = new RegExp(`(?:^|\\})\\s*([^{}]*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{}]*)\\{([^{}]*)\\}`, 'm');
  const match = englishCss.replace(/\/\*[\s\S]*?\*\//g, '').match(pattern);
  assert.ok(match, `missing rule for ${selector}`);
  return match[2];
}

test('every English style is scoped to .english-learn', () => {
  assert.ok(englishCss.length > 0);
  const selectors = selectorsOf(englishCss);
  assert.ok(selectors.length > 25);
  for (const selector of selectors) assert.match(selector, /\.english-learn\b/, selector);
});

test('every English class the page uses has a style or reuses an existing one', () => {
  const source = readFileSync(new URL('../src/features/learn/english/english-learn-page.js', import.meta.url), 'utf8');
  const used = new Set([...source.matchAll(/english-learn__[a-z-]+/g)].map(([name]) => name));
  // Hooks for tests and behaviour only; their look comes from the shared classes next to them.
  const hooksOnly = new Set([
    'english-learn__chapter', 'english-learn__lesson', 'english-learn__empty', 'english-learn__status',
    'english-learn__retry', 'english-learn__restart', 'english-learn__sign-in', 'english-learn__previous',
    'english-learn__next', 'english-learn__all', 'english-learn__arrow', 'english-learn__nav-label',
    'english-learn__play-label', 'english-learn__video-note',
  ]);
  for (const name of used) {
    if (hooksOnly.has(name)) continue;
    assert.ok(englishCss.includes(`.${name}`), `no style for ${name}`);
  }
});

test('options look non-interactive and lists have no bullets', () => {
  const option = rule('.english-learn .english-learn__option ');
  assert.match(option, /cursor:\s*default/);
  assert.doesNotMatch(option, /box-shadow|border-radius|background:\s*var\(--cta/);
  assert.doesNotMatch(englishCss, /\.english-learn__option[^{,]*:hover/);
  assert.match(rule('.english-learn .english-learn__options '), /list-style:\s*none/);
  assert.match(rule('.english-learn .english-learn__options '), /padding:\s*0/);
  assert.match(rule('.english-learn .english-learn__question-list '), /list-style:\s*none/);
});

test('targets, headings, line length and quiet video follow the audit', () => {
  assert.match(rule('.english-learn .english-learn__nav-button '), /min-height:\s*44px/);
  assert.match(rule('.english-learn .english-learn__nav-button '), /border:\s*2px solid var\(--navy/);
  assert.match(englishCss, /\.learn-breadcrumb__current,[\s\S]*?min-height:\s*44px/);
  assert.match(rule('.english-learn .english-learn__heading '), /font-size:\s*1\.15rem/);
  assert.match(englishCss, /max-width:\s*70ch/);
  assert.match(rule('[data-video-state="unavailable"] '), /background:\s*var\(--fill/);
});

test('the lesson keeps one reading column and an empty lesson is not a card in a card', () => {
  // The 70ch rule names every block of the lesson column.
  const selectors = englishCss.replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/([^{}]*\.english-learn__lesson-nav\s*)\{\s*max-width:\s*70ch;\s*\}/)[1];
  for (const part of ['.english-learn__detail .english-learn__video', '.english-learn__detail .english-learn__empty',
    '.english-learn__key-points', '.english-learn__questions', '.learn-lesson__description']) {
    assert.ok(selectors.includes(part), part);
  }
  const empty = rule('.english-learn .english-learn__detail .english-learn__empty ');
  assert.match(empty, /padding:\s*0/);
  assert.match(empty, /border:\s*0/);
  assert.match(empty, /background:\s*none/);
  assert.match(rule('.english-learn .english-learn__detail .english-learn__empty h3'), /font-size:\s*1\.05rem/);
});

test('English error text meets WCAG AA on the student card', () => {
  const color = rule('.english-learn .english-learn__error p').match(/color:\s*(#[0-9a-f]{6})/i)[1];
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
  };
  // The card gradient runs from --card-2 (#f3faff) to --card (#ffffff).
  for (const background of ['#f3faff', '#ffffff']) {
    assert.ok(contrast(color, background) >= 4.5, `${color} on ${background}`);
  }
  // The shared rule the English page used to inherit fails AA.
  assert.ok(contrast('#e5383b', '#f3faff') < 4.5);
});

test('the shared Learn and Maths rules are unchanged by the English block', () => {
  const shared = learnCss.slice(0, learnCss.indexOf('/* ---------- English lessons'));
  assert.match(shared, /\.app-shell--student \.learn-error p,\s*\.app-shell--student \.learn-activity__error \{\s*color: var\(--red\);/);
  assert.doesNotMatch(shared, /english-learn/);
});

// ---------------------------------------------------------------------------
// Boundaries
// ---------------------------------------------------------------------------

test('the page imports only the English model and video rules and uses no storage or auth', () => {
  const source = readFileSync(new URL('../src/features/learn/english/english-learn-page.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path);
  assert.deepEqual(imports, ['./english-learn-model.js', './english-video.js']);
  // Code only: the header comment explains what the page does not use.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /localStorage|sessionStorage|student-store|mock-session|innerHTML|fetch\(|english-read-fixtures|english-fixtures/);
  // Exactly one place builds an iframe: the player, after Play, from a checked URL.
  assert.equal(code.match(/'iframe'/g)?.length, 1);
  assert.match(code, /if \(!isApprovedEmbedUrl\(video\.embedUrl\)\) return null;\s*const frame = el\('iframe'/);
});
