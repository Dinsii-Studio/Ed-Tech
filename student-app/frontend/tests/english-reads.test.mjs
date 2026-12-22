import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import test from 'node:test';
import {
  ENGLISH_READ_ERROR,
  EnglishReadError,
  createEnglishReadsClient,
  isUuid,
} from '../src/services/api/english-reads.js';

// Synthetic API-01 v2 snapshots. Loaded here, in tests only (ENGLISH-HANDOVER.md).
const FIXTURES_URL = new URL('../../../backend/docs/integration/english-read-fixtures.json', import.meta.url);
const fixtures = JSON.parse(readFileSync(FIXTURES_URL, 'utf8'));

const BASE = 'https://api.example.test';
const TOKEN = 'header.payload.signature';
const SUBJECT_ID = '00000000-0000-4000-8000-000000000003';
const CHAPTER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_CHAPTER_ID = '00000000-0000-4000-8000-000000000004';
const CONCEPT_ID = '00000000-0000-4000-8000-000000000002';

const clone = (value) => structuredClone(value);

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A fetch double that records every call and answers with `respond`. */
function fakeFetch(respond = () => jsonResponse(fixtures.subjects)) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetch, calls };
}

function clientWith(options = {}) {
  const { respond, baseUrl = BASE } = options;
  // An explicit `token: undefined` must reach the supplier, so no default here.
  const token = 'token' in options ? options.token : TOKEN;
  const { fetch, calls } = fakeFetch(respond);
  const tokenCalls = [];
  const client = createEnglishReadsClient({
    baseUrl,
    fetch,
    getAccessToken: () => {
      tokenCalls.push(true);
      return token;
    },
  });
  return { client, calls, tokenCalls };
}

function deepFrozen(value) {
  if (value === null || typeof value !== 'object') return true;
  return Object.isFrozen(value) && Object.values(value).every(deepFrozen);
}

// ---------------------------------------------------------------------------
// Named success snapshots
// ---------------------------------------------------------------------------

const SUCCESS_CASES = [
  ['subjects', (c) => c.listSubjects()],
  ['noSubjects', (c) => c.listSubjects()],
  ['chapters', (c) => c.listChapters(SUBJECT_ID)],
  ['noChapters', (c) => c.listChapters(SUBJECT_ID)],
  ['chapter', (c) => c.listChapterConcepts(CHAPTER_ID)],
  ['nullableChapter', (c) => c.listChapterConcepts(CHAPTER_ID)],
  ['empty', (c) => c.listChapterConcepts(CHAPTER_ID)],
  ['otherChapter', (c) => c.listChapterConcepts(OTHER_CHAPTER_ID)],
  ['lesson', (c) => c.getConcept(CONCEPT_ID)],
  ['nullableLesson', (c) => c.getConcept(CONCEPT_ID)],
  ['missingVideo', (c) => c.getConcept(CONCEPT_ID)],
  ['emptyChildren', (c) => c.getConcept(CONCEPT_ID)],
  ['otherLesson', (c) => c.getConcept(CONCEPT_ID)],
];

test('every named success snapshot in the fixture file is covered', () => {
  const named = Object.keys(fixtures).filter((key) => key !== 'errors').sort();
  assert.deepEqual(SUCCESS_CASES.map(([name]) => name).sort(), named);
});

for (const [name, call] of SUCCESS_CASES) {
  test(`fixture ${name} is accepted unchanged and returned deeply frozen`, async () => {
    const { client } = clientWith({ respond: () => jsonResponse(fixtures[name]) });
    const result = await call(client);
    assert.deepEqual(result, fixtures[name]);
    assert.ok(deepFrozen(result));
  });
}

test('nullable fields stay null and child order is preserved as served', async () => {
  const { client } = clientWith({ respond: () => jsonResponse(fixtures.nullableLesson) });
  const lesson = await client.getConcept(CONCEPT_ID);
  assert.equal(lesson.title_en, null);
  assert.equal(lesson.summary_en, null);
  assert.equal(lesson.video.duration_s, null);
  assert.deepEqual(lesson.key_points.map((point) => point.order_no), [1, 2, 3, 4]);

  const missing = clientWith({ respond: () => jsonResponse(fixtures.missingVideo) });
  assert.equal((await missing.client.getConcept(CONCEPT_ID)).video, null);

  const other = clientWith({ respond: () => jsonResponse(fixtures.otherLesson) });
  assert.equal((await other.client.getConcept(CONCEPT_ID)).order_no, 3);
});

// ---------------------------------------------------------------------------
// Request shape
// ---------------------------------------------------------------------------

test('each method sends one GET to its approved route with no body or query', async () => {
  const routes = [
    [(c) => c.listSubjects(), 'subjects', `${BASE}/api/v1/curriculum/subjects`],
    [(c) => c.listChapters(SUBJECT_ID), 'chapters', `${BASE}/api/v1/curriculum/subjects/${SUBJECT_ID}/chapters`],
    [(c) => c.listChapterConcepts(CHAPTER_ID), 'chapter', `${BASE}/api/v1/learn/chapters/${CHAPTER_ID}/concepts`],
    [(c) => c.getConcept(CONCEPT_ID), 'lesson', `${BASE}/api/v1/learn/concepts/${CONCEPT_ID}`],
  ];
  for (const [call, fixture, expectedUrl] of routes) {
    const { client, calls } = clientWith({ respond: () => jsonResponse(fixtures[fixture]) });
    await call(client);
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    assert.equal(url, expectedUrl);
    assert.equal(new URL(url).search, '');
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.get('Accept'), 'application/json');
    assert.equal(init.headers.get('Authorization'), `Bearer ${TOKEN}`);
    assert.equal(init.headers.get('Content-Type'), null);
    assert.deepEqual([...init.headers.keys()].sort(), ['accept', 'authorization']);
  }
});

test('base URL paths and trailing slashes are joined without duplicate slashes', async () => {
  const { client, calls } = clientWith({ baseUrl: 'https://api.example.test/edge/' });
  await client.listSubjects();
  assert.equal(calls[0].url, 'https://api.example.test/edge/api/v1/curriculum/subjects');

  const local = clientWith({ baseUrl: 'http://localhost:8000' });
  await local.client.listSubjects();
  assert.equal(local.calls[0].url, 'http://localhost:8000/api/v1/curriculum/subjects');
});

test('the abort signal is passed through and an abort is rethrown unchanged', async () => {
  const controller = new AbortController();
  const { client, calls } = clientWith({
    respond: () => {
      throw new DOMException('Aborted', 'AbortError');
    },
  });
  await assert.rejects(client.listSubjects({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls[0].init.signal, controller.signal);
});

// ---------------------------------------------------------------------------
// Token supplier
// ---------------------------------------------------------------------------

test('the client requires an injected token supplier and never makes its own', () => {
  assert.throws(() => createEnglishReadsClient({ baseUrl: BASE, fetch: async () => {} }), {
    name: 'TypeError',
  });
  assert.throws(() => createEnglishReadsClient({
    baseUrl: BASE,
    fetch: async () => {},
    getAccessToken: 'token',
  }), { name: 'TypeError' });
});

test('no Authorization header is sent when the supplier has no token', async () => {
  for (const token of [null, undefined, '']) {
    const { client, calls } = clientWith({ token });
    await client.listSubjects();
    assert.equal(calls[0].init.headers.get('Authorization'), null);
    assert.deepEqual([...calls[0].init.headers.keys()], ['accept']);
  }
});

test('the supplier is asked on every request, async suppliers are awaited', async () => {
  let issued = 0;
  const { fetch, calls } = fakeFetch();
  const client = createEnglishReadsClient({
    baseUrl: BASE,
    fetch,
    getAccessToken: async () => `token-${++issued}`,
  });
  await client.listSubjects();
  await client.listSubjects();
  assert.deepEqual(
    calls.map(({ init }) => init.headers.get('Authorization')),
    ['Bearer token-1', 'Bearer token-2'],
  );
});

test('an unusable token or a failing supplier rejects before any request', async () => {
  for (const token of [42, {}, 'has space', 'line\nbreak']) {
    const { client, calls } = clientWith({ token });
    await assert.rejects(client.listSubjects(), { name: 'TypeError' });
    assert.equal(calls.length, 0);
  }

  const { fetch, calls } = fakeFetch();
  const failure = new Error('session store unavailable');
  const client = createEnglishReadsClient({
    baseUrl: BASE,
    fetch,
    getAccessToken: () => {
      throw failure;
    },
  });
  await assert.rejects(client.listSubjects(), (error) => error === failure);
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('the base URL is required and follows the runtime configuration rules', () => {
  const options = { fetch: async () => {}, getAccessToken: () => null };
  for (const baseUrl of ['', '   ', 42]) {
    assert.throws(() => createEnglishReadsClient({ ...options, baseUrl }), { name: 'TypeError' });
  }
  for (const baseUrl of [
    'http://api.example.test',
    'https://user:secret@api.example.test',
    'ftp://api.example.test',
    'https://api.example.test/?x=1',
    'https://api.example.test/#frag',
  ]) {
    assert.throws(() => createEnglishReadsClient({ ...options, baseUrl }), { name: 'TypeError' }, baseUrl);
  }
});

test('with the default mock runtime configuration there is no base URL to call', () => {
  assert.equal(globalThis.DINSII_CONFIG, undefined);
  assert.throws(
    () => createEnglishReadsClient({ fetch: async () => {}, getAccessToken: () => null }),
    { name: 'TypeError' },
  );
});

// ---------------------------------------------------------------------------
// UUID validation
// ---------------------------------------------------------------------------

test('isUuid accepts canonical UUID strings in either case only', () => {
  assert.ok(isUuid(CONCEPT_ID));
  assert.ok(isUuid('6F9619FF-8B86-D011-B42D-00C04FC964FF'));
  for (const value of [
    'bad',
    '',
    null,
    undefined,
    42,
    `${CONCEPT_ID} `,
    `{${CONCEPT_ID}}`,
    CONCEPT_ID.replaceAll('-', ''),
    `${CONCEPT_ID}/../x`,
    '00000000-0000-4000-8000-00000000000g',
  ]) {
    assert.equal(isUuid(value), false, String(value));
  }
});

test('malformed path IDs are rejected before the token or network is used', async () => {
  const methods = [
    ['listChapters', 'subject_id'],
    ['listChapterConcepts', 'chapter_id'],
    ['getConcept', 'concept_id'],
  ];
  for (const [method, field] of methods) {
    for (const id of ['bad', '', null, undefined, 7, '../learn', `${CONCEPT_ID}?x=1`]) {
      const { client, calls, tokenCalls } = clientWith();
      await assert.rejects(client[method](id), (error) => {
        assert.ok(error instanceof EnglishReadError);
        assert.equal(error.category, ENGLISH_READ_ERROR.INVALID_REQUEST);
        assert.equal(error.status, 0);
        assert.equal(error.retryable, false);
        assert.deepEqual(error.details.map((detail) => detail.location), [`path.${field}`]);
        return true;
      });
      assert.equal(calls.length, 0);
      assert.equal(tokenCalls.length, 0);
    }
  }
});

// ---------------------------------------------------------------------------
// Error bodies (API-01 "Failures and client handling")
// ---------------------------------------------------------------------------

const ERROR_CASES = [
  // fixture, status, category, code, retryable
  ['401', 401, ENGLISH_READ_ERROR.AUTHENTICATION, 'authentication_required', false],
  ['invalid', 401, ENGLISH_READ_ERROR.AUTHENTICATION, 'invalid_token', false],
  ['anonymous', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'anonymous_not_allowed', false],
  ['profile', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'profile_required', false],
  ['suspended', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'account_suspended', false],
  ['role', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'forbidden', false],
  ['unlinked', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'forbidden', false],
  ['403', 403, ENGLISH_READ_ERROR.FORBIDDEN, 'consent_required', false],
  ['404', 404, ENGLISH_READ_ERROR.NOT_FOUND, 'not_found', false],
  ['subject', 404, ENGLISH_READ_ERROR.NOT_FOUND, 'not_found', false],
  ['route', 404, ENGLISH_READ_ERROR.NOT_FOUND, 'not_found', false],
  ['method', 405, ENGLISH_READ_ERROR.UNEXPECTED_STATUS, 'method_not_allowed', false],
  ['oversize', 413, ENGLISH_READ_ERROR.UNEXPECTED_STATUS, 'content_too_large', false],
  ['422', 422, ENGLISH_READ_ERROR.VALIDATION, 'validation_error', false],
  ['chapterId', 422, ENGLISH_READ_ERROR.VALIDATION, 'validation_error', false],
  ['conceptId', 422, ENGLISH_READ_ERROR.VALIDATION, 'validation_error', false],
  ['500', 500, ENGLISH_READ_ERROR.SERVER, 'internal_error', true],
  ['503', 503, ENGLISH_READ_ERROR.SERVER, 'database_unavailable', false],
  ['authConfig', 503, ENGLISH_READ_ERROR.SERVER, 'authentication_unavailable', true],
  ['authProvider', 503, ENGLISH_READ_ERROR.SERVER, 'authentication_unavailable', true],
];

test('all 20 error fixtures are covered', () => {
  assert.equal(ERROR_CASES.length, 20);
  assert.deepEqual(ERROR_CASES.map(([name]) => name).sort(), Object.keys(fixtures.errors).sort());
});

for (const [name, status, category, code, retryable] of ERROR_CASES) {
  test(`error ${name} (${status} ${code}) maps to ${category}`, async () => {
    const body = fixtures.errors[name];
    const { client } = clientWith({ respond: () => jsonResponse(body, status) });
    await assert.rejects(client.getConcept(CONCEPT_ID), (error) => {
      assert.ok(error instanceof EnglishReadError);
      assert.equal(error.status, status);
      assert.equal(error.category, category);
      assert.equal(error.code, code);
      assert.equal(error.retryable, retryable);
      assert.equal(error.requiresAuthentication, status === 401);
      assert.equal(error.serverMessage, body.error.message);
      // The display message is fixed per category, never the server text.
      assert.notEqual(error.message, body.error.message);
      if (status === 422) {
        assert.deepEqual(error.details, body.error.details);
      } else {
        assert.equal(error.details, null);
      }
      return true;
    });
  });
}

test('the status decides the category even without a JSON error envelope', async () => {
  const cases = [
    [new Response('<html>Bad gateway</html>', { status: 502 }), ENGLISH_READ_ERROR.SERVER, true],
    [jsonResponse({ detail: 'Forbidden' }, 403), ENGLISH_READ_ERROR.FORBIDDEN, false],
    [jsonResponse({ error: { code: 7 } }, 401), ENGLISH_READ_ERROR.AUTHENTICATION, false],
    [new Response(null, { status: 404 }), ENGLISH_READ_ERROR.NOT_FOUND, false],
  ];
  for (const [response, category, retryable] of cases) {
    const { client } = clientWith({ respond: () => response });
    await assert.rejects(client.listSubjects(), (error) => {
      assert.equal(error.category, category);
      assert.equal(error.code, null);
      assert.equal(error.serverMessage, null);
      assert.equal(error.retryable, retryable);
      return true;
    });
  }
});

test('unknown codes keep the status category and malformed 422 details are dropped', async () => {
  const unknown = clientWith({
    respond: () => jsonResponse({ error: { code: 'new_code', message: 'x', details: null } }, 403),
  });
  await assert.rejects(unknown.client.listSubjects(), {
    category: ENGLISH_READ_ERROR.FORBIDDEN,
    code: 'new_code',
  });

  const details = clientWith({
    respond: () => jsonResponse({
      error: { code: 'validation_error', message: 'x', details: [{ location: 1 }] },
    }, 422),
  });
  await assert.rejects(details.client.listSubjects(), (error) => {
    assert.equal(error.category, ENGLISH_READ_ERROR.VALIDATION);
    assert.equal(error.details, null);
    return true;
  });
});

test('success statuses other than 200 and redirects are unexpected', async () => {
  for (const status of [201, 204, 301, 400, 418]) {
    const response = status === 204 || status === 301
      ? new Response(null, { status })
      : jsonResponse(fixtures.subjects, status);
    const { client } = clientWith({ respond: () => response });
    await assert.rejects(client.listSubjects(), {
      category: ENGLISH_READ_ERROR.UNEXPECTED_STATUS,
      status,
    });
  }
});

test('a failed request is a retryable network error, never fallback data', async () => {
  const cause = new TypeError('Failed to fetch');
  const { client } = clientWith({
    respond: () => {
      throw cause;
    },
  });
  await assert.rejects(client.listSubjects(), (error) => {
    assert.equal(error.category, ENGLISH_READ_ERROR.NETWORK);
    assert.equal(error.retryable, true);
    assert.equal(error.cause, cause);
    return true;
  });
});

// ---------------------------------------------------------------------------
// Malformed and unexpected success bodies
// ---------------------------------------------------------------------------

async function assertMalformed(call, body, label) {
  const respond = typeof body === 'function' ? body : () => jsonResponse(body);
  const { client } = clientWith({ respond });
  await assert.rejects(call(client), (error) => {
    assert.ok(error instanceof EnglishReadError, label);
    assert.equal(error.category, ENGLISH_READ_ERROR.MALFORMED_RESPONSE, label);
    assert.equal(error.status, 200, label);
    assert.equal(error.retryable, false, label);
    return true;
  }, label);
}

function lessonWith(mutate) {
  const body = clone(fixtures.lesson);
  mutate(body);
  return body;
}

test('non-JSON and enveloped success bodies are malformed', async () => {
  const subjects = (c) => c.listSubjects();
  await assertMalformed(subjects, () => new Response('not json', { status: 200 }), 'not json');
  await assertMalformed(subjects, () => new Response('', { status: 200 }), 'empty');
  await assertMalformed(subjects, { data: fixtures.subjects }, '{ data } envelope');
  await assertMalformed(subjects, null, 'null');
  await assertMalformed(subjects, [], 'array');
  await assertMalformed(subjects, 'subjects', 'string');
});

test('discovery bodies must match the exact field allowlists', async () => {
  const subjects = (c) => c.listSubjects();
  const subjectCases = [
    ['extra top-level field', (b) => { b.total = 1; }],
    ['null array', (b) => { b.subjects = null; }],
    ['omitted nullable icon', (b) => { delete b.subjects[0].icon; }],
    ['extra subject field', (b) => { b.subjects[0].board = 'CBSE'; }],
    ['non-UUID id', (b) => { b.subjects[0].id = '3'; }],
    ['numeric name', (b) => { b.subjects[0].name_en = 1; }],
  ];
  for (const [label, mutate] of subjectCases) {
    const body = clone(fixtures.subjects);
    mutate(body);
    await assertMalformed(subjects, body, label);
  }

  const chapters = (c) => c.listChapters(SUBJECT_ID);
  const chapterCases = [
    ['other subject_id', (b) => { b.subject_id = CHAPTER_ID; }],
    ['zero order_no', (b) => { b.chapters[0].order_no = 0; }],
    ['fractional grade', (b) => { b.chapters[0].grade = 8.5; }],
    ['string difficulty', (b) => { b.chapters[0].concepts[0].difficulty = '1'; }],
    ['missing concept code', (b) => { delete b.chapters[0].concepts[0].code; }],
    ['null concepts', (b) => { b.chapters[0].concepts = null; }],
  ];
  for (const [label, mutate] of chapterCases) {
    const body = clone(fixtures.chapters);
    mutate(body);
    await assertMalformed(chapters, body, label);
  }
});

test('chapter concept lists must match the exact field allowlists', async () => {
  const list = (c) => c.listChapterConcepts(CHAPTER_ID);
  const cases = [
    ['other chapter id', (b) => { b.chapter.id = OTHER_CHAPTER_ID; }],
    ['extra chapter field', (b) => { b.chapter.title_en = 'Chapter 1'; }],
    ['omitted nullable title', (b) => { delete b.concepts[0].title_en; }],
    ['null est_minutes', (b) => { b.concepts[0].est_minutes = null; }],
    ['negative est_minutes', (b) => { b.concepts[0].est_minutes = -1; }],
    ['discovery fields leaked', (b) => { b.concepts[0].difficulty = 1; }],
  ];
  for (const [label, mutate] of cases) {
    const body = clone(fixtures.chapter);
    mutate(body);
    await assertMalformed(list, body, label);
  }
});

test('lesson bodies reject answer data, draft metadata and unusable media', async () => {
  const get = (c) => c.getConcept(CONCEPT_ID);
  const cases = [
    ['other concept id', (b) => { b.id = CHAPTER_ID; }],
    ['answer flag on an option', (b) => { b.questions[0].options[1].is_correct = true; }],
    ['correct option on a question', (b) => { b.questions[0].correct_option_id = b.questions[0].options[1].id; }],
    ['explanation on a question', (b) => { b.questions[0].explanation = 'Because.'; }],
    ['draft status on the lesson', (b) => { b.status = 'draft'; }],
    ['omitted video', (b) => { delete b.video; }],
    ['omitted summary', (b) => { delete b.summary_en; }],
    ['unapproved provider', (b) => { b.video.provider = 'dailymotion'; }],
    ['empty external id', (b) => { b.video.external_id = ''; }],
    ['extra video field', (b) => { b.video.url = 'https://example.test/v'; }],
    ['negative duration', (b) => { b.video.duration_s = -5; }],
    ['plain string key point', (b) => { b.key_points[0] = 'text'; }],
    ['null key points', (b) => { b.key_points = null; }],
    ['null options', (b) => { b.questions[0].options = null; }],
    ['non-UUID option id', (b) => { b.questions[0].options[0].id = 'a'; }],
    ['zero option order', (b) => { b.questions[0].options[0].order_no = 0; }],
    ['numeric prompt', (b) => { b.questions[0].prompt = 1; }],
  ];
  for (const [label, mutate] of cases) {
    await assertMalformed(get, lessonWith(mutate), label);
  }
});

test('IDs that differ only in letter case still match the requested ID', async () => {
  const id = '6f9619ff-8b86-4011-b42d-00c04fc964ff';
  const { client, calls } = clientWith({ respond: () => jsonResponse(lessonWith((b) => { b.id = id; })) });
  const lesson = await client.getConcept(id.toUpperCase());
  assert.equal(lesson.id, id);
  assert.ok(calls[0].url.endsWith(`/learn/concepts/${id.toUpperCase()}`));
});

// ---------------------------------------------------------------------------
// Fixtures never reach shipped code
// ---------------------------------------------------------------------------

function sourceFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = new URL(`${name}${statSync(new URL(name, directory)).isDirectory() ? '/' : ''}`, directory);
    if (path.href.endsWith('/')) return sourceFiles(path);
    return /\.(js|mjs|html)$/.test(name) ? [path] : [];
  });
}

test('no shipped Student App source loads the English fixtures', () => {
  const sources = sourceFiles(new URL('../src/', import.meta.url));
  assert.ok(sources.length > 50);
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /english-read-fixtures/, file.pathname);
    assert.doesNotMatch(text, /DEMO_VIDEO1/, file.pathname);
  }
  const mockAdapter = readFileSync(new URL('../src/services/api/mock-adapter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(
    mockAdapter,
    /english-reads|\/api\/v1\/(learn|curriculum)\//,
    'the shipped mock adapter must not serve API-01 learner reads',
  );
});
