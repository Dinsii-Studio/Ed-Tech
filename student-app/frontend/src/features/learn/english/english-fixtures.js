/**
 * Synthetic English lessons for mock mode (API-01 v2 shapes only).
 *
 * This is NOT reviewed curriculum and NOT the backend's test snapshots
 * (the API-01 English snapshots in backend/docs/integration are for client tests
 * only). Every ID, title and question here is invented sample text owned by
 * the frontend, so the English screens can be used before live reads exist.
 *
 * The data is served through the real createEnglishReadsClient() with an
 * in-memory fetch: the same paths, the same field allowlists, the same error
 * envelope. Nothing leaves the browser, no token is created or read, and
 * nothing is written to storage.
 *
 * Videos: there is no approved, playable synthetic video ID. Every fixture
 * lesson either has no video (null) or carries a server-reserved stub ID,
 * which english-video.js blocks, so the player is never offered and no
 * provider is contacted.
 */
import { createEnglishReadsClient } from '../../../services/api/english-reads.js';

/** A non-routable origin: requests to it are answered in memory, never sent. */
export const FIXTURE_ORIGIN = 'https://english-fixtures.invalid';
const API = `${FIXTURE_ORIGIN}/api/v1`;

// Synthetic UUIDs (version 4 layout), recognisable by their zero prefix.
const id = (suffix) => `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;

const SUBJECT = id('e0001');
const MATHS = id('e0002');
const CHAPTER_1 = id('e1001');
const CHAPTER_2 = id('e1002');
const CHAPTER_3 = id('e1003');

const NOUNS = id('e2001');
const VERBS = id('e2002');
const ADJECTIVES = id('e2003');
const SENTENCES = id('e2004');
const UNTITLED = id('e2005');

/** Read-only options: no correct flags exist in API-01, and none are added. */
function question(number, conceptKey, prompt, options) {
  return {
    id: id(`e3${conceptKey}${String(number).padStart(2, '0')}`),
    order_no: number,
    prompt,
    options: options.map((text, index) => ({
      id: id(`e4${conceptKey}${String(number).padStart(2, '0')}${index + 1}`),
      order_no: index + 1,
      text,
    })),
  };
}

const points = (...texts) => texts.map((text, index) => ({ order_no: index + 1, text }));

const LESSONS = Object.freeze({
  [NOUNS]: {
    id: NOUNS,
    order_no: 1,
    title_en: 'Nouns: naming words',
    est_minutes: 10,
    summary_en: 'A noun names a person, a place, an animal or a thing.',
    // A server-reserved stub: blocked, shown as "video not available".
    video: { provider: 'youtube', external_id: 'REPLACE_ME', duration_s: 180 },
    key_points: points(
      'A noun is a naming word.',
      'Nouns can name people, places, animals and things.',
      'A proper noun names one special person or place and starts with a capital letter.',
    ),
    questions: [
      question(1, '1', 'Which word is a noun?', ['run', 'happy', 'garden', 'quickly']),
      question(2, '1', 'Which word names a place?', ['school', 'jump', 'blue', 'softly']),
      question(3, '1', 'Which word is a proper noun?', ['city', 'Delhi', 'river', 'teacher']),
      question(4, '1', 'How many nouns are in "The cat sat on the mat"?', ['one', 'two', 'three', 'four']),
      question(5, '1', 'Which word names an animal?', ['tall', 'elephant', 'sing', 'under']),
    ],
  },
  [VERBS]: {
    id: VERBS,
    order_no: 2,
    title_en: 'Verbs: action words',
    est_minutes: 12,
    summary_en: 'A verb tells us what someone or something does.',
    video: null,
    key_points: points(
      'A verb is an action word.',
      'Every sentence needs a verb.',
      'Some verbs, like "is" and "are", tell us what something is.',
    ),
    questions: [
      question(1, '2', 'Which word is a verb?', ['book', 'swim', 'green', 'chair']),
      question(2, '2', 'Find the verb: "Birds fly in the sky."', ['Birds', 'fly', 'in', 'sky']),
      question(3, '2', 'Which sentence has an action word?', ['The red ball.', 'A big tree.', 'Ravi kicks the ball.', 'My blue bag.']),
      question(4, '2', 'Which word completes "She ___ a song"?', ['sings', 'song', 'happy', 'loud']),
      question(5, '2', 'Which word is not a verb?', ['eat', 'write', 'window', 'read']),
    ],
  },
  [ADJECTIVES]: {
    id: ADJECTIVES,
    order_no: 3,
    title_en: 'Adjectives: describing words',
    est_minutes: null,
    summary_en: null,
    video: null,
    key_points: points(
      'An adjective describes a noun.',
      'Adjectives can tell us colour, size, shape or number.',
    ),
    questions: [],
  },
  [SENTENCES]: {
    id: SENTENCES,
    order_no: 1,
    title_en: 'Making a sentence',
    est_minutes: 8,
    summary_en: 'A sentence is a group of words that makes complete sense.',
    video: null,
    key_points: points(
      'A sentence begins with a capital letter.',
      'A sentence ends with a full stop, a question mark or an exclamation mark.',
      'A sentence has a naming part and a doing part.',
    ),
    questions: [
      question(1, '4', 'Which is a complete sentence?', ['the big dog', 'The dog barks.', 'barks loudly', 'big and brown']),
      question(2, '4', 'How should a sentence begin?', ['With a capital letter', 'With a number', 'With a full stop', 'With a comma']),
      question(3, '4', 'Which mark ends a question?', ['.', '?', ',', '!']),
      question(4, '4', 'What is the naming part of "Asha reads a book"?', ['Asha', 'reads', 'a', 'book']),
      question(5, '4', 'Which sentence is written correctly?', ['we play cricket', 'We play cricket.', 'we Play cricket.', 'We play cricket']),
    ],
  },
  // No title, no minutes and no activities: exercises the numbered fallbacks.
  [UNTITLED]: {
    id: UNTITLED,
    order_no: 2,
    title_en: null,
    est_minutes: null,
    summary_en: null,
    video: null,
    key_points: [],
    questions: [],
  },
});

const summary = ({ id: conceptId, order_no, title_en, est_minutes }) => ({
  id: conceptId,
  order_no,
  title_en,
  // API-01 summaries require an integer; unknown durations are 0 here and hidden by the UI.
  est_minutes: est_minutes ?? 0,
});

const detail = (lesson) => ({ ...summary(lesson), ...lesson, est_minutes: lesson.est_minutes ?? 0 });

const CHAPTER_LESSONS = Object.freeze({
  [CHAPTER_1]: [NOUNS, VERBS, ADJECTIVES],
  [CHAPTER_2]: [SENTENCES, UNTITLED],
  [CHAPTER_3]: [],
});

const CHAPTER_ORDER = Object.freeze({ [CHAPTER_1]: 1, [CHAPTER_2]: 2, [CHAPTER_3]: 3 });

function discoveryConcept(conceptId, index) {
  const lesson = LESSONS[conceptId];
  return {
    id: conceptId,
    code: `syn-english-${index + 1}`,
    difficulty: 1,
    est_minutes: lesson.est_minutes ?? 0,
    order_no: index + 1,
  };
}

/** Success bodies by path, built fresh for each call so nothing is shared or mutated. */
function bodies() {
  const map = {
    '/curriculum/subjects': {
      subjects: [
        { id: MATHS, code: 'maths', name_en: 'Mathematics', icon: null },
        { id: SUBJECT, code: 'english', name_en: 'English', icon: null },
      ],
    },
    [`/curriculum/subjects/${SUBJECT}/chapters`]: {
      subject_id: SUBJECT,
      chapters: Object.keys(CHAPTER_LESSONS).map((chapterId) => ({
        id: chapterId,
        order_no: CHAPTER_ORDER[chapterId],
        board: 'CBSE',
        grade: 3,
        concepts: CHAPTER_LESSONS[chapterId].map(discoveryConcept),
      })),
    },
  };
  for (const [chapterId, conceptIds] of Object.entries(CHAPTER_LESSONS)) {
    map[`/learn/chapters/${chapterId}/concepts`] = {
      chapter: { id: chapterId, order_no: CHAPTER_ORDER[chapterId] },
      concepts: conceptIds.map((conceptId, index) => ({ ...summary(LESSONS[conceptId]), order_no: index + 1 })),
    };
  }
  for (const lesson of Object.values(LESSONS)) {
    map[`/learn/concepts/${lesson.id}`] = detail(lesson);
  }
  return map;
}

/** The API-01 error envelope, as the FastAPI handlers emit it. */
const failure = (status, code, message) => ({ status, body: { error: { code, message, details: null } } });

/**
 * Scenarios for tests and manual QA. The app itself always uses 'default'.
 * Each one answers every read the same way, like the matching API-01 status.
 */
export const FIXTURE_SCENARIOS = Object.freeze({
  default: null,
  noSubjects: { '/curriculum/subjects': { status: 200, body: { subjects: [] } } },
  noEnglish: {
    '/curriculum/subjects': {
      status: 200,
      body: { subjects: [{ id: MATHS, code: 'maths', name_en: 'Mathematics', icon: null }] },
    },
  },
  noChapters: {
    [`/curriculum/subjects/${SUBJECT}/chapters`]: { status: 200, body: { subject_id: SUBJECT, chapters: [] } },
  },
  signedOut: { '*': failure(401, 'authentication_required', 'Authentication required.') },
  consentRequired: { '*': failure(403, 'consent_required', 'Consent required.') },
  suspended: { '*': failure(403, 'account_suspended', 'Account suspended.') },
  restricted: { '*': failure(403, 'forbidden', 'Forbidden.') },
  notFound: { '*': failure(404, 'not_found', 'Not found.') },
  unavailable: { '*': failure(503, 'authentication_unavailable', 'Authentication unavailable.') },
});

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'private, no-store',
    ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
  },
});

function abortError() {
  return new DOMException('The read was cancelled.', 'AbortError');
}

/**
 * An in-memory fetch for the fixture origin only. Any other URL, method or
 * body is refused, so it can never be mistaken for, or turned into, a live call.
 */
export function createFixtureFetch({ scenario = 'default', delayMs = 0 } = {}) {
  if (!Object.hasOwn(FIXTURE_SCENARIOS, scenario)) {
    throw new TypeError(`Unknown English fixture scenario: ${scenario}`);
  }
  if (!Number.isSafeInteger(delayMs) || delayMs < 0) {
    throw new TypeError('delayMs must be a non-negative integer.');
  }
  const overrides = FIXTURE_SCENARIOS[scenario] ?? {};

  return async function fixtureFetch(url, init = {}) {
    const target = String(url);
    if (!target.startsWith(`${API}/`)) throw new TypeError('English fixtures answer only the fixture origin.');
    if ((init.method ?? 'GET') !== 'GET' || init.body !== undefined) {
      throw new TypeError('English fixtures answer only GET reads without a body.');
    }
    const { signal } = init;
    if (signal?.aborted) throw abortError();
    if (delayMs > 0) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, delayMs);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(abortError());
        }, { once: true });
      });
    }
    const path = target.slice(API.length);
    const override = overrides[path] ?? overrides['*'];
    if (override) return json(override.status, override.body);
    const body = bodies()[path];
    return body
      ? json(200, body)
      : json(404, failure(404, 'not_found', 'Not found.').body);
  };
}

/**
 * The English reads client for mock mode: the real client, fixture transport.
 * getAccessToken returns null because no token exists in mock mode.
 */
export function createEnglishFixtureClient(options = {}) {
  return createEnglishReadsClient({
    getAccessToken: () => null,
    baseUrl: FIXTURE_ORIGIN,
    fetch: createFixtureFetch(options),
  });
}

/** Synthetic IDs, exported for tests only. */
export const FIXTURE_IDS = Object.freeze({
  subject: SUBJECT,
  chapters: Object.freeze([CHAPTER_1, CHAPTER_2, CHAPTER_3]),
  lessons: Object.freeze({ NOUNS, VERBS, ADJECTIVES, SENTENCES, UNTITLED }),
});
