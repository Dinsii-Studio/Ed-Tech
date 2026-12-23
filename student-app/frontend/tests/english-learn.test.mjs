import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ENGLISH_READ_ERROR,
  EnglishReadError,
  createEnglishReadsClient,
} from '../src/services/api/english-reads.js';
import {
  ENGLISH_EMPTY,
  ENGLISH_SUBJECT_CODE,
  ENGLISH_UI_ERROR,
  MAX_RETRIES,
  adjacentLessons,
  chapterLabel,
  chapterListView,
  conceptListView,
  emptyState,
  errorState,
  lessonLabel,
  lessonView,
  minutesLabel,
  retryAllowed,
  selectEnglishSubject,
  sortChapters,
  summaryText,
} from '../src/features/learn/english/english-learn-model.js';

// Synthetic API-01 snapshots, loaded in tests only.
const fixtures = JSON.parse(readFileSync(
  new URL('../../../backend/docs/integration/english-read-fixtures.json', import.meta.url),
  'utf8',
));
const clone = (value) => structuredClone(value);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function deepFrozen(value) {
  if (value === null || typeof value !== 'object') return true;
  return Object.isFrozen(value) && Object.values(value).every(deepFrozen);
}

// ---------------------------------------------------------------------------
// Subject selection
// ---------------------------------------------------------------------------

test('the English subject is selected by its code', () => {
  assert.equal(ENGLISH_SUBJECT_CODE, 'english');
  const state = selectEnglishSubject(fixtures.subjects);
  assert.deepEqual(state, {
    status: 'ready',
    subject: { id: fixtures.subjects.subjects[0].id, name: 'English' },
  });
  assert.ok(deepFrozen(state));
});

test('English is found among other subjects, never matched by name or case', () => {
  const body = {
    subjects: [
      { id: id(90), code: 'mathematics', name_en: 'English', icon: null },
      { id: id(91), code: 'English', name_en: 'English', icon: null },
      { id: id(92), code: 'english', name_en: '  ', icon: '📚' },
    ],
  };
  assert.deepEqual(selectEnglishSubject(body).subject, { id: id(92), name: 'English' });
});

test('no subjects and no English subject are separate empty states', () => {
  assert.equal(selectEnglishSubject(fixtures.noSubjects).kind, ENGLISH_EMPTY.NO_SUBJECTS);
  const onlyMaths = { subjects: [{ id: id(90), code: 'mathematics', name_en: 'Mathematics', icon: null }] };
  assert.equal(selectEnglishSubject(onlyMaths).kind, ENGLISH_EMPTY.NO_ENGLISH_SUBJECT);
  for (const body of [null, undefined, {}, { subjects: null }]) {
    assert.equal(selectEnglishSubject(body).kind, ENGLISH_EMPTY.NO_SUBJECTS);
  }
});

// ---------------------------------------------------------------------------
// Chapters
// ---------------------------------------------------------------------------

test('chapters become "Chapter N" items from order_no', () => {
  const view = chapterListView(fixtures.chapters);
  assert.deepEqual(view, {
    status: 'ready',
    subjectId: fixtures.chapters.subject_id,
    chapters: [{ id: fixtures.chapters.chapters[0].id, orderNo: 1, label: 'Chapter 1', lessonCount: 1 }],
  });
  assert.ok(deepFrozen(view));
});

test('chapters sort by order_no then UUID, with gaps kept and the input untouched', () => {
  const chapter = (n, order) => ({ id: id(n), order_no: order, board: 'CBSE', grade: 8, concepts: [] });
  const input = [chapter(5, 3), chapter(2, 1), chapter(9, 7), chapter(1, 3)];
  const before = clone(input);
  assert.deepEqual(sortChapters(input).map((c) => [c.order_no, c.id]), [
    [1, id(2)], [3, id(1)], [3, id(5)], [7, id(9)],
  ]);
  assert.deepEqual(input, before);
  assert.deepEqual(
    chapterListView({ subject_id: id(3), chapters: input }).chapters.map((c) => c.label),
    ['Chapter 1', 'Chapter 3', 'Chapter 3', 'Chapter 7'],
  );
  assert.deepEqual(sortChapters(null), []);
});

test('UUID tie-breaks ignore letter case', () => {
  const lower = { id: 'aaaaaaaa-0000-4000-8000-000000000000', order_no: 1 };
  const upper = { id: 'BBBBBBBB-0000-4000-8000-000000000000', order_no: 1 };
  assert.deepEqual(sortChapters([upper, lower]), [lower, upper]);
});

test('no chapters is its own empty state', () => {
  const view = chapterListView(fixtures.noChapters);
  assert.equal(view.status, 'empty');
  assert.equal(view.kind, ENGLISH_EMPTY.NO_CHAPTERS);
  assert.equal(chapterListView(null).kind, ENGLISH_EMPTY.NO_CHAPTERS);
});

test('chapter labels never invent a title', () => {
  assert.equal(chapterLabel({ order_no: 4 }), 'Chapter 4');
  for (const value of [null, {}, { order_no: 0 }, { order_no: -1 }, { order_no: 1.5 }, { order_no: '2' }]) {
    assert.equal(chapterLabel(value), 'Chapter', JSON.stringify(value));
  }
});

// ---------------------------------------------------------------------------
// Lesson lists
// ---------------------------------------------------------------------------

test('a chapter lesson list keeps mapping order and uses titles and minutes', () => {
  const view = conceptListView(fixtures.chapter);
  assert.deepEqual(view, {
    status: 'ready',
    chapter: { id: fixtures.chapter.chapter.id, orderNo: 1, label: 'Chapter 1' },
    lessons: [{
      id: fixtures.chapter.concepts[0].id,
      orderNo: 1,
      label: 'Identifying Subjects and Predicates',
      hasTitle: true,
      minutesLabel: '10 min',
    }],
  });
  assert.ok(deepFrozen(view));
});

test('a null lesson title falls back to a numbered label', () => {
  const [item] = conceptListView(fixtures.nullableChapter).lessons;
  assert.equal(item.label, 'Lesson 1');
  assert.equal(item.hasTitle, false);
  assert.equal(lessonLabel({ title_en: '   ', order_no: 2 }), 'Lesson 2');
  assert.equal(lessonLabel({ title_en: '  Nouns  ', order_no: 2 }), 'Nouns');
  assert.equal(lessonLabel({ title_en: 7, order_no: 3 }), 'Lesson 3');
  assert.equal(lessonLabel({ title_en: null, order_no: 0 }), 'Lesson');
  assert.equal(lessonLabel(null), 'Lesson');
});

test('lesson lists sort by mapping order then UUID and preserve gaps', () => {
  const summary = (n, order) => ({ id: id(n), order_no: order, title_en: null, est_minutes: 5 });
  const body = { chapter: { id: id(1), order_no: 2 }, concepts: [summary(8, 5), summary(3, 2), summary(4, 2)] };
  const view = conceptListView(body);
  assert.deepEqual(view.lessons.map((l) => [l.orderNo, l.id, l.label]), [
    [2, id(3), 'Lesson 2'], [2, id(4), 'Lesson 2'], [5, id(8), 'Lesson 5'],
  ]);
  assert.equal(view.chapter.label, 'Chapter 2');
});

test('an empty chapter is its own empty state and keeps the chapter context', () => {
  const view = conceptListView(fixtures.empty);
  assert.equal(view.status, 'empty');
  assert.equal(view.kind, ENGLISH_EMPTY.NO_CONCEPTS);
  assert.deepEqual(view.chapter, { id: fixtures.empty.chapter.id, orderNo: 1, label: 'Chapter 1' });
});

test('minutes are shown only for positive whole numbers', () => {
  assert.equal(minutesLabel(10), '10 min');
  for (const value of [0, -5, 2.5, null, undefined, '10', Number.NaN]) {
    assert.equal(minutesLabel(value), null, String(value));
  }
});

test('navigation follows the selected chapter list, not the lesson detail', () => {
  const summary = (n, order) => ({ id: id(n), order_no: order, title_en: `L${n}`, est_minutes: 5 });
  const list = conceptListView({
    chapter: { id: id(1), order_no: 1 },
    concepts: [summary(10, 1), summary(11, 2), summary(12, 4)],
  });
  assert.deepEqual(
    [adjacentLessons(list, id(11)).previous.id, adjacentLessons(list, id(11)).next.id],
    [id(10), id(12)],
  );
  assert.equal(adjacentLessons(list, id(10)).previous, null);
  assert.equal(adjacentLessons(list, id(12)).next, null);
  assert.deepEqual(adjacentLessons(list, id(99)), { previous: null, next: null });
  assert.deepEqual(adjacentLessons(conceptListView(fixtures.empty), id(10)), { previous: null, next: null });
  assert.equal(adjacentLessons(list, id(11).toUpperCase()).next.id, id(12));
});

// ---------------------------------------------------------------------------
// Lesson detail
// ---------------------------------------------------------------------------

test('a lesson becomes read-only view data with ordered points and questions', () => {
  const view = lessonView(fixtures.lesson);
  assert.equal(view.status, 'ready');
  assert.equal(view.title, 'Identifying Subjects and Predicates');
  assert.equal(view.hasTitle, true);
  assert.equal(view.orderNo, 1);
  assert.equal(view.minutesLabel, '10 min');
  assert.equal(view.summary, fixtures.lesson.summary_en);
  assert.deepEqual(view.keyPoints, fixtures.lesson.key_points.map((point) => point.text));
  assert.equal(view.questions.length, 5);
  const [first] = view.questions;
  assert.deepEqual(first, {
    id: fixtures.lesson.questions[0].id,
    orderNo: 1,
    number: 1,
    prompt: fixtures.lesson.questions[0].prompt,
    options: fixtures.lesson.questions[0].options.map((option, index) => ({
      id: option.id,
      orderNo: option.order_no,
      marker: 'ABCD'[index],
      text: option.text,
    })),
    readOnly: true,
  });
  assert.deepEqual(view.emptySections, []);
  assert.equal(view.empty, null);
  assert.ok(deepFrozen(view));
});

test('questions carry no answer, selection or score state', () => {
  const view = lessonView(fixtures.lesson);
  for (const question of view.questions) {
    assert.deepEqual(Object.keys(question).sort(), ['id', 'number', 'options', 'orderNo', 'prompt', 'readOnly']);
    assert.equal(question.readOnly, true);
    for (const option of question.options) {
      assert.deepEqual(Object.keys(option).sort(), ['id', 'marker', 'orderNo', 'text']);
    }
  }
});

test('the fixture lesson video is never embeddable', () => {
  for (const name of ['lesson', 'nullableLesson', 'emptyChildren', 'otherLesson']) {
    const { video } = lessonView(fixtures[name]);
    assert.equal(video.status, 'unavailable', name);
    assert.equal('embedUrl' in video, false, name);
  }
  assert.equal(lessonView(fixtures.missingVideo).video.reason, 'missing');
});

test('nullable lesson fields fall back or hide', () => {
  const view = lessonView(fixtures.nullableLesson);
  assert.equal(view.title, 'Lesson 1');
  assert.equal(view.hasTitle, false);
  assert.equal(view.summary, null);
  assert.equal(summaryText({ summary_en: '   ' }), null);
  assert.equal(summaryText(null), null);
  assert.equal(lessonView({ ...clone(fixtures.lesson), est_minutes: 0 }).minutesLabel, null);
});

test('a lesson with no key points and no questions is its own empty state', () => {
  const view = lessonView(fixtures.emptyChildren);
  assert.deepEqual(view.emptySections, ['key_points', 'questions']);
  assert.equal(view.empty.kind, ENGLISH_EMPTY.NO_LESSON_DETAILS);
  assert.equal(view.summary, fixtures.emptyChildren.summary_en);

  const pointsOnly = { ...clone(fixtures.lesson), questions: [] };
  assert.deepEqual(lessonView(pointsOnly).emptySections, ['questions']);
  assert.equal(lessonView(pointsOnly).empty, null);
});

test('the selected chapter position wins over the detail order', () => {
  // lesson reports position 1, but the student came from otherChapter, where it is 3.
  const [listItem] = conceptListView(fixtures.otherChapter).lessons;
  const nullTitle = { ...clone(fixtures.lesson), title_en: null };
  assert.equal(lessonView(nullTitle, { listItem }).orderNo, 3);
  assert.equal(lessonView(nullTitle, { listItem }).title, 'Lesson 3');
  assert.equal(lessonView(fixtures.otherLesson).orderNo, 3);
  assert.equal(lessonView(nullTitle).title, 'Lesson 1');
});

test('lesson children are sorted, and blank entries are dropped or numbered', () => {
  const lesson = clone(fixtures.lesson);
  lesson.key_points = [
    { order_no: 3, text: 'third' },
    { order_no: 1, text: 'first' },
    { order_no: 2, text: '   ' },
  ];
  lesson.questions = [
    {
      id: id(21),
      order_no: 2,
      prompt: '  ',
      options: [
        { id: id(32), order_no: 2, text: 'second' },
        { id: id(31), order_no: 2, text: 'tie' },
        { id: id(30), order_no: 1, text: '' },
      ],
    },
    { id: id(20), order_no: 1, prompt: 'Q1', options: [] },
  ];
  const view = lessonView(lesson);
  assert.deepEqual(view.keyPoints, ['first', 'third']);
  assert.deepEqual(view.questions.map((q) => [q.number, q.prompt]), [[1, 'Q1'], [2, 'Question 2']]);
  assert.deepEqual(view.questions[0].options, []);
  assert.deepEqual(
    view.questions[1].options.map((o) => [o.marker, o.text, o.id]),
    [['A', 'tie', id(31)], ['B', 'second', id(32)]],
  );
});

// ---------------------------------------------------------------------------
// Empty and error states
// ---------------------------------------------------------------------------

test('every empty state has fixed copy and unknown kinds are rejected', () => {
  for (const kind of Object.values(ENGLISH_EMPTY)) {
    const state = emptyState(kind);
    assert.equal(state.status, 'empty');
    assert.equal(state.kind, kind);
    assert.ok(state.title && state.message);
  }
  assert.equal(new Set(Object.values(ENGLISH_EMPTY).map((kind) => emptyState(kind).title)).size, 5);
  assert.throws(() => emptyState('nope'), { name: 'TypeError' });
});

const ERROR_FIXTURE_STATUS = {
  401: 401, invalid: 401, anonymous: 403, profile: 403, suspended: 403, role: 403,
  unlinked: 403, 403: 403, 404: 404, subject: 404, route: 404, method: 405,
  oversize: 413, 422: 422, chapterId: 422, conceptId: 422, 500: 500, 503: 503,
  authConfig: 503, authProvider: 503,
};

/** The error the real english-reads.js client raises for one error fixture body. */
async function readErrorFor(name) {
  const client = createEnglishReadsClient({
    baseUrl: 'https://api.example.test',
    getAccessToken: () => null,
    fetch: async () => new Response(JSON.stringify(fixtures.errors[name]), {
      status: ERROR_FIXTURE_STATUS[name],
      headers: { 'Content-Type': 'application/json' },
    }),
  });
  try {
    await client.getConcept(id(2));
  } catch (error) {
    return error;
  }
  throw new Error(`fixture ${name} did not fail`);
}

const EXPECTED_UI = {
  401: [ENGLISH_UI_ERROR.SIGN_IN_REQUIRED, false, true, 'sign_in'],
  invalid: [ENGLISH_UI_ERROR.SIGN_IN_REQUIRED, false, true, 'sign_in'],
  anonymous: [ENGLISH_UI_ERROR.RESTRICTED, false, true, null],
  profile: [ENGLISH_UI_ERROR.RESTRICTED, false, true, null],
  suspended: [ENGLISH_UI_ERROR.ACCOUNT_SUSPENDED, false, true, null],
  role: [ENGLISH_UI_ERROR.RESTRICTED, false, true, null],
  unlinked: [ENGLISH_UI_ERROR.RESTRICTED, false, true, null],
  403: [ENGLISH_UI_ERROR.CONSENT_REQUIRED, false, true, null],
  404: [ENGLISH_UI_ERROR.UNAVAILABLE, false, true, 'restart'],
  subject: [ENGLISH_UI_ERROR.UNAVAILABLE, false, true, 'restart'],
  route: [ENGLISH_UI_ERROR.UNAVAILABLE, false, true, 'restart'],
  method: [ENGLISH_UI_ERROR.FAILED, false, false, null],
  oversize: [ENGLISH_UI_ERROR.FAILED, false, false, null],
  422: [ENGLISH_UI_ERROR.INVALID_LINK, false, true, 'restart'],
  chapterId: [ENGLISH_UI_ERROR.INVALID_LINK, false, true, 'restart'],
  conceptId: [ENGLISH_UI_ERROR.INVALID_LINK, false, true, 'restart'],
  500: [ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE, true, false, null],
  503: [ENGLISH_UI_ERROR.SERVICE_UNAVAILABLE, false, false, null],
  authConfig: [ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE, true, false, null],
  authProvider: [ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE, true, false, null],
};

test('all 20 error fixtures have an expected UI state', () => {
  assert.deepEqual(Object.keys(EXPECTED_UI).sort(), Object.keys(fixtures.errors).sort());
});

for (const [name, [kind, canRetry, clearContent, action]] of Object.entries(EXPECTED_UI)) {
  test(`error fixture ${name} becomes the ${kind} UI state`, async () => {
    const error = await readErrorFor(name);
    assert.ok(error instanceof EnglishReadError);
    const state = errorState(error);
    assert.deepEqual(
      { status: state.status, kind: state.kind, canRetry: state.canRetry, clearContent: state.clearContent, action: state.action },
      { status: 'error', kind, canRetry, clearContent, action },
    );
    assert.ok(state.title && state.message);
    // Server text is never displayed.
    assert.notEqual(state.message, fixtures.errors[name].error.message);
    assert.ok(Object.isFrozen(state));
  });
}

test('client-side, network and response failures have explicit states', () => {
  const cases = [
    [ENGLISH_READ_ERROR.INVALID_REQUEST, {}, ENGLISH_UI_ERROR.INVALID_LINK, false],
    [ENGLISH_READ_ERROR.NETWORK, { retryable: true }, ENGLISH_UI_ERROR.OFFLINE, true],
    [ENGLISH_READ_ERROR.MALFORMED_RESPONSE, { status: 200 }, ENGLISH_UI_ERROR.FAILED, false],
    [ENGLISH_READ_ERROR.UNEXPECTED_STATUS, { status: 418 }, ENGLISH_UI_ERROR.FAILED, false],
    [ENGLISH_READ_ERROR.FORBIDDEN, { status: 403, code: 'something_new' }, ENGLISH_UI_ERROR.RESTRICTED, false],
    [ENGLISH_READ_ERROR.SERVER, { status: 502, retryable: true }, ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE, true],
  ];
  for (const [category, options, kind, canRetry] of cases) {
    const state = errorState(new EnglishReadError(category, options));
    assert.equal(state.kind, kind, category);
    assert.equal(state.canRetry, canRetry, category);
  }
});

test('aborted reads produce no UI state and unknown errors are generic', () => {
  assert.equal(errorState(new DOMException('Aborted', 'AbortError')), null);
  for (const error of [new TypeError('boom'), new Error('x'), null, undefined, 'string']) {
    const state = errorState(error);
    assert.equal(state.kind, ENGLISH_UI_ERROR.FAILED);
    assert.equal(state.canRetry, false);
  }
});

test('retries are bounded', () => {
  const retryable = errorState(new EnglishReadError(ENGLISH_READ_ERROR.NETWORK, { retryable: true }));
  const final = errorState(new EnglishReadError(ENGLISH_READ_ERROR.FORBIDDEN, { status: 403 }));
  assert.equal(MAX_RETRIES, 2);
  assert.deepEqual([0, 1, 2, 3].map((attempts) => retryAllowed(retryable, attempts)), [true, true, false, false]);
  assert.equal(retryAllowed(final, 0), false);
  assert.equal(retryAllowed(null, 0), false);
  assert.equal(retryAllowed(retryable, -1), false);
  assert.equal(retryAllowed(retryable, 0.5), false);
});

// ---------------------------------------------------------------------------
// Boundaries
// ---------------------------------------------------------------------------

test('the model is pure: no DOM, network, storage or fixtures', () => {
  const source = readFileSync(new URL('../src/features/learn/english/english-learn-model.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.|createElement|fetch\(|localStorage|sessionStorage|english-read-fixtures|DEMO_VIDEO1|mock/i);
});

test('the English modules are wired into the app only through english-route.js', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const englishImports = (file) => [...read(file).matchAll(/from '([^']*learn\/english\/[^']*)'/g)].map(([, path]) => path);
  assert.deepEqual(englishImports('../src/app/routes.js'), ['../features/learn/english/english-route.js']);
  // The Learn tab links to the route; it does not import or render English modules.
  assert.deepEqual(englishImports('../src/features/learn/learn-hub.js'), []);
  assert.match(read('../src/features/learn/learn-hub.js'), /href = '#\/student\/learn\/english'/);
  for (const file of ['../src/shared/layouts/student-layout.js', '../src/main.js', '../src/features/learn/learn-page.js']) {
    assert.doesNotMatch(read(file), /learn\/english\/|english-learn|english-video|english-fixtures/, file);
  }
});
