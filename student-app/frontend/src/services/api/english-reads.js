/**
 * English learner reads (API-01 v2, backend/docs/integration/API-01-READS.md).
 *
 * Read-only client for the four approved GET routes under /api/v1:
 *   /curriculum/subjects
 *   /curriculum/subjects/{subject_id}/chapters
 *   /learn/chapters/{chapter_id}/concepts
 *   /learn/concepts/{concept_id}
 *
 * - Success bodies are unwrapped (no { data } envelope) and are checked against
 *   the exact API-01 field allowlists. Anything else is a malformed response.
 * - The access token comes only from the injected getAccessToken supplier. This
 *   module never creates, stores, refreshes or caches tokens or payloads.
 * - There is no mock adapter and no fixture fallback: a failure is always
 *   reported as an EnglishReadError, never replaced by demo data.
 */
import { getRuntimeConfig } from '../../config/env.js';

const API_PREFIX = '/api/v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_PROVIDERS = new Set(['youtube', 'vimeo']);

export const ENGLISH_READ_ERROR = Object.freeze({
  /** Rejected before sending: a path ID is not a UUID. No request was made. */
  INVALID_REQUEST: 'invalid_request',
  /** 401: credentials missing, invalid or expired. Obtain or renew a session. */
  AUTHENTICATION: 'authentication',
  /** 403: signed in but not allowed (consent, suspension, role, link). Stop. */
  FORBIDDEN: 'forbidden',
  /** 404: unknown, hidden or out-of-scope resource. Show unavailable. */
  NOT_FOUND: 'not_found',
  /** 422: the server rejected a path parameter. Fix the ID; do not retry as is. */
  VALIDATION: 'validation',
  /** 5xx: server or dependency failure. See `retryable`. */
  SERVER: 'server',
  /** Any other status (for example 405 or 413): a client defect. */
  UNEXPECTED_STATUS: 'unexpected_status',
  /** A success body that is not JSON or does not match the contract. */
  MALFORMED_RESPONSE: 'malformed_response',
  /** The request did not complete (offline, DNS, CORS, refused). */
  NETWORK: 'network',
});

const SAFE_MESSAGES = Object.freeze({
  [ENGLISH_READ_ERROR.INVALID_REQUEST]: 'This lesson link is not valid.',
  [ENGLISH_READ_ERROR.AUTHENTICATION]: 'Please sign in to continue.',
  [ENGLISH_READ_ERROR.FORBIDDEN]: 'You do not have access to this content.',
  [ENGLISH_READ_ERROR.NOT_FOUND]: 'This content is not available.',
  [ENGLISH_READ_ERROR.VALIDATION]: 'This lesson link is not valid.',
  [ENGLISH_READ_ERROR.SERVER]: 'Learning content is temporarily unavailable.',
  [ENGLISH_READ_ERROR.UNEXPECTED_STATUS]: 'Learning content could not be loaded.',
  [ENGLISH_READ_ERROR.MALFORMED_RESPONSE]: 'Learning content could not be loaded.',
  [ENGLISH_READ_ERROR.NETWORK]: 'Check your connection and try again.',
});

/**
 * 503 database_unavailable means missing configuration (operator action), so a
 * retry cannot help. authentication_unavailable covers both missing
 * configuration and a temporarily unavailable verifier; the two share one code
 * and the message must not be parsed, so it is treated as retryable (bounded
 * retry is the caller's responsibility).
 */
const NON_RETRYABLE_SERVER_CODES = new Set(['database_unavailable']);

export class EnglishReadError extends Error {
  constructor(category, {
    status = 0,
    code = null,
    serverMessage = null,
    details = null,
    retryable = false,
    cause,
  } = {}) {
    super(SAFE_MESSAGES[category] ?? SAFE_MESSAGES[ENGLISH_READ_ERROR.UNEXPECTED_STATUS], { cause });
    this.name = 'EnglishReadError';
    this.category = category;
    this.status = status;
    /** Stable error.code from the body, or null when the body was not the envelope. */
    this.code = code;
    /** error.message from the body. API-01 allows it for safe display only. */
    this.serverMessage = serverMessage;
    /** null, or the validated [{ location, message }] list of a 422. */
    this.details = details;
    this.retryable = retryable;
    /** True for 401: a future auth layer may renew the session once, then sign in. */
    this.requiresAuthentication = category === ENGLISH_READ_ERROR.AUTHENTICATION;
  }
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

// ---------------------------------------------------------------------------
// Response validation: exact field allowlists, nullable never omitted.
// ---------------------------------------------------------------------------

class ShapeError extends Error {}

function fail(path, expectation) {
  throw new ShapeError(`${path} ${expectation}`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function object(value, path, keys) {
  if (!isPlainObject(value)) fail(path, 'must be an object');
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(path, `must have exactly the fields ${expected.join(', ')}`);
  }
  return value;
}

function array(value, path, item) {
  if (!Array.isArray(value)) fail(path, 'must be an array');
  return value.map((entry, index) => item(entry, `${path}[${index}]`));
}

function string(value, path) {
  if (typeof value !== 'string') fail(path, 'must be a string');
  return value;
}

function nullableString(value, path) {
  return value === null ? null : string(value, path);
}

function integer(value, path) {
  if (!Number.isSafeInteger(value)) fail(path, 'must be an integer');
  return value;
}

function nonNegativeInteger(value, path) {
  if (integer(value, path) < 0) fail(path, 'must not be negative');
  return value;
}

function positiveInteger(value, path) {
  if (integer(value, path) < 1) fail(path, 'must be a positive integer');
  return value;
}

function uuid(value, path) {
  if (!isUuid(value)) fail(path, 'must be a UUID string');
  return value;
}

function sameId(actual, expected, path) {
  if (actual.toLowerCase() !== expected.toLowerCase()) fail(path, 'does not match the requested ID');
}

function subject(value, path) {
  object(value, path, ['id', 'code', 'name_en', 'icon']);
  return {
    id: uuid(value.id, `${path}.id`),
    code: string(value.code, `${path}.code`),
    name_en: string(value.name_en, `${path}.name_en`),
    icon: nullableString(value.icon, `${path}.icon`),
  };
}

function discoveryConcept(value, path) {
  object(value, path, ['id', 'code', 'difficulty', 'est_minutes', 'order_no']);
  return {
    id: uuid(value.id, `${path}.id`),
    code: string(value.code, `${path}.code`),
    difficulty: integer(value.difficulty, `${path}.difficulty`),
    est_minutes: nonNegativeInteger(value.est_minutes, `${path}.est_minutes`),
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
  };
}

function chapter(value, path) {
  object(value, path, ['id', 'order_no', 'board', 'grade', 'concepts']);
  return {
    id: uuid(value.id, `${path}.id`),
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
    board: string(value.board, `${path}.board`),
    grade: integer(value.grade, `${path}.grade`),
    concepts: array(value.concepts, `${path}.concepts`, discoveryConcept),
  };
}

const SUMMARY_FIELDS = ['id', 'order_no', 'title_en', 'est_minutes'];

function summaryFields(value, path) {
  return {
    id: uuid(value.id, `${path}.id`),
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
    title_en: nullableString(value.title_en, `${path}.title_en`),
    est_minutes: nonNegativeInteger(value.est_minutes, `${path}.est_minutes`),
  };
}

function summary(value, path) {
  object(value, path, SUMMARY_FIELDS);
  return summaryFields(value, path);
}

function video(value, path) {
  if (value === null) return null;
  object(value, path, ['provider', 'external_id', 'duration_s']);
  if (!VIDEO_PROVIDERS.has(value.provider)) fail(`${path}.provider`, 'must be youtube or vimeo');
  if (string(value.external_id, `${path}.external_id`) === '') fail(`${path}.external_id`, 'must not be empty');
  return {
    provider: value.provider,
    external_id: value.external_id,
    duration_s: value.duration_s === null
      ? null
      : nonNegativeInteger(value.duration_s, `${path}.duration_s`),
  };
}

function keyPoint(value, path) {
  object(value, path, ['order_no', 'text']);
  return {
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
    text: string(value.text, `${path}.text`),
  };
}

function option(value, path) {
  object(value, path, ['id', 'order_no', 'text']);
  return {
    id: uuid(value.id, `${path}.id`),
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
    text: string(value.text, `${path}.text`),
  };
}

function question(value, path) {
  object(value, path, ['id', 'order_no', 'prompt', 'options']);
  return {
    id: uuid(value.id, `${path}.id`),
    order_no: positiveInteger(value.order_no, `${path}.order_no`),
    prompt: string(value.prompt, `${path}.prompt`),
    options: array(value.options, `${path}.options`, option),
  };
}

function parseSubjects(body) {
  object(body, 'body', ['subjects']);
  return { subjects: array(body.subjects, 'subjects', subject) };
}

function parseChapters(body, subjectId) {
  object(body, 'body', ['subject_id', 'chapters']);
  sameId(uuid(body.subject_id, 'subject_id'), subjectId, 'subject_id');
  return {
    subject_id: body.subject_id,
    chapters: array(body.chapters, 'chapters', chapter),
  };
}

function parseChapterConcepts(body, chapterId) {
  object(body, 'body', ['chapter', 'concepts']);
  object(body.chapter, 'chapter', ['id', 'order_no']);
  sameId(uuid(body.chapter.id, 'chapter.id'), chapterId, 'chapter.id');
  return {
    chapter: {
      id: body.chapter.id,
      order_no: positiveInteger(body.chapter.order_no, 'chapter.order_no'),
    },
    concepts: array(body.concepts, 'concepts', summary),
  };
}

function parseLesson(body, conceptId) {
  object(body, 'body', [...SUMMARY_FIELDS, 'summary_en', 'video', 'key_points', 'questions']);
  const lesson = summaryFields(body, 'body');
  sameId(lesson.id, conceptId, 'id');
  return {
    ...lesson,
    summary_en: nullableString(body.summary_en, 'summary_en'),
    video: video(body.video, 'video'),
    key_points: array(body.key_points, 'key_points', keyPoint),
    questions: array(body.questions, 'questions', question),
  };
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Failure classification: the HTTP status is authoritative.
// ---------------------------------------------------------------------------

function validationDetails(details) {
  if (!Array.isArray(details)) return null;
  const valid = details.every((entry) => isPlainObject(entry)
    && typeof entry.location === 'string'
    && typeof entry.message === 'string');
  return valid
    ? deepFreeze(details.map(({ location, message }) => ({ location, message })))
    : null;
}

/** Reads the { error: { code, message, details } } envelope, or nulls if absent. */
function errorEnvelope(body) {
  const error = isPlainObject(body) ? body.error : undefined;
  if (!isPlainObject(error) || typeof error.code !== 'string') {
    return { code: null, serverMessage: null, details: null };
  }
  return {
    code: error.code,
    serverMessage: typeof error.message === 'string' ? error.message : null,
    details: validationDetails(error.details),
  };
}

function categoryForStatus(status) {
  if (status === 401) return ENGLISH_READ_ERROR.AUTHENTICATION;
  if (status === 403) return ENGLISH_READ_ERROR.FORBIDDEN;
  if (status === 404) return ENGLISH_READ_ERROR.NOT_FOUND;
  if (status === 422) return ENGLISH_READ_ERROR.VALIDATION;
  if (status >= 500 && status <= 599) return ENGLISH_READ_ERROR.SERVER;
  return ENGLISH_READ_ERROR.UNEXPECTED_STATUS;
}

function httpError(status, body) {
  const category = categoryForStatus(status);
  const envelope = errorEnvelope(body);
  return new EnglishReadError(category, {
    status,
    ...envelope,
    details: category === ENGLISH_READ_ERROR.VALIDATION ? envelope.details : null,
    retryable: category === ENGLISH_READ_ERROR.SERVER
      && !NON_RETRYABLE_SERVER_CODES.has(envelope.code),
  });
}

function isAbort(error) {
  return error?.name === 'AbortError';
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/**
 * @param {object} options
 * @param {() => (string | null | undefined | Promise<string | null | undefined>)} options.getAccessToken
 *   Returns the signed-in student's access token, or null/undefined when there
 *   is none (the request is then sent without Authorization and the server
 *   answers 401). Required: there is no default and no generated token.
 * @param {string} [options.baseUrl] API origin (and optional path), validated
 *   like DINSII_CONFIG.apiBaseUrl. Defaults to the runtime configuration.
 * @param {typeof fetch} [options.fetch] Injected for tests.
 */
export function createEnglishReadsClient({
  getAccessToken,
  baseUrl = getRuntimeConfig().apiBaseUrl,
  fetch: fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof getAccessToken !== 'function') {
    throw new TypeError('getAccessToken must be a function.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetch must be a function.');
  }
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
    throw new TypeError('English reads need an API base URL.');
  }
  // Same rules as DINSII_CONFIG: HTTPS outside localhost, no embedded credentials.
  const { apiBaseUrl } = getRuntimeConfig({ apiMode: 'http', apiBaseUrl: baseUrl });
  const parsedBase = new URL(apiBaseUrl);
  if (parsedBase.search || parsedBase.hash) {
    throw new TypeError('The API base URL must not contain a query or fragment.');
  }
  const root = apiBaseUrl.replace(/\/+$/, '') + API_PREFIX;

  async function authorizationHeader() {
    const token = await getAccessToken();
    if (token === null || token === undefined || token === '') return null;
    if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) {
      throw new TypeError('getAccessToken must return a token string, null or undefined.');
    }
    return `Bearer ${token}`;
  }

  async function read(path, parse, { signal } = {}) {
    const headers = new Headers({ Accept: 'application/json' });
    const authorization = await authorizationHeader();
    if (authorization) headers.set('Authorization', authorization);

    let response;
    try {
      response = await fetchImpl(root + path, {
        method: 'GET',
        headers,
        signal,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new EnglishReadError(ENGLISH_READ_ERROR.NETWORK, { retryable: true, cause: error });
    }

    let body;
    let parsed = true;
    try {
      body = await response.json();
    } catch (error) {
      if (isAbort(error)) throw error;
      parsed = false;
    }

    if (response.status !== 200) {
      throw httpError(response.status, parsed ? body : undefined);
    }
    if (!parsed) {
      throw new EnglishReadError(ENGLISH_READ_ERROR.MALFORMED_RESPONSE, { status: 200 });
    }
    try {
      return deepFreeze(parse(body));
    } catch (error) {
      if (!(error instanceof ShapeError)) throw error;
      throw new EnglishReadError(ENGLISH_READ_ERROR.MALFORMED_RESPONSE, {
        status: 200,
        serverMessage: null,
        cause: error,
      });
    }
  }

  function requireId(value, field) {
    if (!isUuid(value)) {
      throw new EnglishReadError(ENGLISH_READ_ERROR.INVALID_REQUEST, {
        details: deepFreeze([{ location: `path.${field}`, message: 'Must be a UUID string.' }]),
      });
    }
    return encodeURIComponent(value);
  }

  // Each method rejects (never throws synchronously) so callers handle one path.
  return Object.freeze({
    listSubjects: async (options) => read('/curriculum/subjects', parseSubjects, options),

    listChapters: async (subjectId, options) => read(
      `/curriculum/subjects/${requireId(subjectId, 'subject_id')}/chapters`,
      (body) => parseChapters(body, subjectId),
      options,
    ),

    listChapterConcepts: async (chapterId, options) => read(
      `/learn/chapters/${requireId(chapterId, 'chapter_id')}/concepts`,
      (body) => parseChapterConcepts(body, chapterId),
      options,
    ),

    getConcept: async (conceptId, options) => read(
      `/learn/concepts/${requireId(conceptId, 'concept_id')}`,
      (body) => parseLesson(body, conceptId),
      options,
    ),
  });
}
