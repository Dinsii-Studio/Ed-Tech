/**
 * English learning view model (API-01 v2 learner reads).
 *
 * Pure functions that turn english-reads.js results into plain, frozen view
 * data for a future UI. No DOM, no network, no storage, no fixture data.
 * Questions are read-only: there is no answer state, scoring or inference.
 */
import { ENGLISH_READ_ERROR, EnglishReadError } from '../../../services/api/english-reads.js';
import { videoState } from './english-video.js';

export const ENGLISH_SUBJECT_CODE = 'english';

/** Distinct empty states (ENGLISH-HANDOVER.md test matrix). */
export const ENGLISH_EMPTY = Object.freeze({
  NO_SUBJECTS: 'no_subjects',
  NO_ENGLISH_SUBJECT: 'no_english_subject',
  NO_CHAPTERS: 'no_chapters',
  NO_CONCEPTS: 'no_concepts',
  NO_LESSON_DETAILS: 'no_lesson_details',
});

const EMPTY_COPY = Object.freeze({
  [ENGLISH_EMPTY.NO_SUBJECTS]: {
    title: 'No subjects yet',
    message: 'There are no subjects available for your class right now.',
  },
  [ENGLISH_EMPTY.NO_ENGLISH_SUBJECT]: {
    title: 'English is not available yet',
    message: 'English lessons are not available for your class right now.',
  },
  [ENGLISH_EMPTY.NO_CHAPTERS]: {
    title: 'No chapters yet',
    message: 'English chapters for your class will appear here when they are ready.',
  },
  [ENGLISH_EMPTY.NO_CONCEPTS]: {
    title: 'No lessons in this chapter yet',
    message: 'Lessons for this chapter will appear here when they are ready.',
  },
  [ENGLISH_EMPTY.NO_LESSON_DETAILS]: {
    title: 'This lesson has no activities yet',
    message: 'Key points and questions for this lesson will appear here when they are ready.',
  },
});

export function emptyState(kind) {
  const copy = EMPTY_COPY[kind];
  if (!copy) throw new TypeError(`Unknown English empty state: ${kind}`);
  return Object.freeze({ status: 'empty', kind, ...copy });
}

// ---------------------------------------------------------------------------
// Labels and nullable values
// ---------------------------------------------------------------------------

function cleanText(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' ? null : text;
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

/** "Chapter 1". Discovery chapters have no titles (API-01), only order_no. */
export function chapterLabel(chapter) {
  return isPositiveInteger(chapter?.order_no) ? `Chapter ${chapter.order_no}` : 'Chapter';
}

/** The lesson title, or a numbered fallback such as "Lesson 1". Never invented. */
export function lessonLabel(summary) {
  const title = cleanText(summary?.title_en);
  if (title) return title;
  return isPositiveInteger(summary?.order_no) ? `Lesson ${summary.order_no}` : 'Lesson';
}

/** "10 min", or null to hide an unknown or unusable estimate. */
export function minutesLabel(minutes) {
  return isPositiveInteger(minutes) ? `${minutes} min` : null;
}

/** The lesson summary, or null to hide it. */
export function summaryText(lesson) {
  return cleanText(lesson?.summary_en);
}

// ---------------------------------------------------------------------------
// Ordering: order_no ascending, then UUID ascending (API-01), stable copies.
// ---------------------------------------------------------------------------

function compareId(left, right) {
  const a = String(left ?? '').toLowerCase();
  const b = String(right ?? '').toLowerCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

export function byOrder(left, right) {
  return (left.order_no - right.order_no) || compareId(left.id, right.id);
}

function sorted(items) {
  return Array.isArray(items) ? [...items].sort(byOrder) : [];
}

export function sortChapters(chapters) {
  return sorted(chapters);
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

/** Selects the English subject by code. Subject codes are unique. */
export function selectEnglishSubject(body) {
  const subjects = Array.isArray(body?.subjects) ? body.subjects : [];
  if (subjects.length === 0) return emptyState(ENGLISH_EMPTY.NO_SUBJECTS);
  const subject = subjects.find((item) => item?.code === ENGLISH_SUBJECT_CODE);
  if (!subject) return emptyState(ENGLISH_EMPTY.NO_ENGLISH_SUBJECT);
  return Object.freeze({
    status: 'ready',
    subject: Object.freeze({ id: subject.id, name: cleanText(subject.name_en) ?? 'English' }),
  });
}

/** Chapters of the English subject, ordered, with "Chapter N" labels. */
export function chapterListView(body) {
  const chapters = sortChapters(body?.chapters);
  if (chapters.length === 0) return emptyState(ENGLISH_EMPTY.NO_CHAPTERS);
  return Object.freeze({
    status: 'ready',
    subjectId: body.subject_id,
    chapters: Object.freeze(chapters.map((chapter) => Object.freeze({
      id: chapter.id,
      orderNo: chapter.order_no,
      label: chapterLabel(chapter),
      lessonCount: Array.isArray(chapter.concepts) ? chapter.concepts.length : 0,
    }))),
  });
}

function lessonItem(summary) {
  return Object.freeze({
    id: summary.id,
    orderNo: summary.order_no,
    label: lessonLabel(summary),
    hasTitle: cleanText(summary.title_en) !== null,
    minutesLabel: minutesLabel(summary.est_minutes),
  });
}

/**
 * The lesson list of the selected chapter, in mapping order. This list, not the
 * lesson detail, defines position and navigation in that chapter.
 */
export function conceptListView(body) {
  const chapter = Object.freeze({
    id: body?.chapter?.id,
    orderNo: body?.chapter?.order_no,
    label: chapterLabel(body?.chapter),
  });
  const concepts = sorted(body?.concepts);
  if (concepts.length === 0) {
    return Object.freeze({ ...emptyState(ENGLISH_EMPTY.NO_CONCEPTS), chapter });
  }
  return Object.freeze({
    status: 'ready',
    chapter,
    lessons: Object.freeze(concepts.map(lessonItem)),
  });
}

/** Previous and next lessons in the selected chapter's list, or null. */
export function adjacentLessons(listView, conceptId) {
  const lessons = listView?.status === 'ready' ? listView.lessons : [];
  const index = lessons.findIndex((item) => compareId(item.id, conceptId) === 0);
  if (index < 0) return Object.freeze({ previous: null, next: null });
  return Object.freeze({
    previous: lessons[index - 1] ?? null,
    next: lessons[index + 1] ?? null,
  });
}

function optionView(option, index) {
  return Object.freeze({
    id: option.id,
    orderNo: option.order_no,
    marker: String.fromCharCode(65 + (index % 26)),
    text: cleanText(option.text),
  });
}

function questionView(question, index) {
  const options = sorted(question.options)
    .filter((option) => cleanText(option.text) !== null)
    .map(optionView);
  return Object.freeze({
    id: question.id,
    orderNo: question.order_no,
    number: index + 1,
    prompt: cleanText(question.prompt) ?? `Question ${index + 1}`,
    options: Object.freeze(options),
    readOnly: true,
  });
}

/**
 * The lesson detail as view data.
 * @param {object} lesson getConcept() result.
 * @param {object} [context]
 * @param {object} [context.listItem] the lesson's item from the selected
 *   chapter's conceptListView. Its position wins over the detail's order_no,
 *   because the detail cannot know which chapter the student came from.
 */
export function lessonView(lesson, { listItem } = {}) {
  const orderNo = isPositiveInteger(listItem?.orderNo) ? listItem.orderNo : lesson.order_no;
  // Key points have no ID: order_no alone decides (byOrder treats a missing ID as equal).
  const keyPoints = sorted(lesson.key_points)
    .map((point) => cleanText(point.text))
    .filter((text) => text !== null);
  const questions = sorted(lesson.questions).map(questionView);
  const emptySections = [
    ...(keyPoints.length === 0 ? ['key_points'] : []),
    ...(questions.length === 0 ? ['questions'] : []),
  ];
  return Object.freeze({
    status: 'ready',
    id: lesson.id,
    orderNo,
    title: lessonLabel({ title_en: lesson.title_en, order_no: orderNo }),
    hasTitle: cleanText(lesson.title_en) !== null,
    minutesLabel: minutesLabel(lesson.est_minutes),
    summary: summaryText(lesson),
    video: videoState(lesson.video),
    keyPoints: Object.freeze(keyPoints),
    questions: Object.freeze(questions),
    emptySections: Object.freeze(emptySections),
    empty: emptySections.length === 2
      ? emptyState(ENGLISH_EMPTY.NO_LESSON_DETAILS)
      : null,
  });
}

// ---------------------------------------------------------------------------
// Errors as explicit UI states
// ---------------------------------------------------------------------------

export const ENGLISH_UI_ERROR = Object.freeze({
  SIGN_IN_REQUIRED: 'sign_in_required',
  CONSENT_REQUIRED: 'consent_required',
  ACCOUNT_SUSPENDED: 'account_suspended',
  RESTRICTED: 'restricted',
  UNAVAILABLE: 'unavailable',
  INVALID_LINK: 'invalid_link',
  TEMPORARILY_UNAVAILABLE: 'temporarily_unavailable',
  SERVICE_UNAVAILABLE: 'service_unavailable',
  OFFLINE: 'offline',
  FAILED: 'failed',
});

/** At most this many retries of one failed read, then the student is told to come back later. */
export const MAX_RETRIES = 2;

/** Replaces a retryable error's "try again" message once no retry is offered. */
export const RETRIES_USED_MESSAGE = 'English lessons still could not load. Please try again later.';

const ERROR_COPY = Object.freeze({
  [ENGLISH_UI_ERROR.SIGN_IN_REQUIRED]: ['Please sign in', 'Sign in again to see your English lessons.'],
  [ENGLISH_UI_ERROR.CONSENT_REQUIRED]: ['Waiting for a parent', 'A parent or guardian needs to finish setting up your account first.'],
  [ENGLISH_UI_ERROR.ACCOUNT_SUSPENDED]: ['Account not active', 'This account is not active right now. Please ask a grown-up for help.'],
  [ENGLISH_UI_ERROR.RESTRICTED]: ['No access', 'You do not have access to these lessons.'],
  [ENGLISH_UI_ERROR.UNAVAILABLE]: ['Not available', 'This content is not available. Choose another lesson.'],
  [ENGLISH_UI_ERROR.INVALID_LINK]: ['Link not valid', 'This lesson link is not valid. Start again from the chapter list.'],
  [ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE]: ['Lessons are taking a break', 'English lessons could not load. Please try again.'],
  [ENGLISH_UI_ERROR.SERVICE_UNAVAILABLE]: ['Lessons are not available', 'English lessons are not available right now. Please try again later.'],
  [ENGLISH_UI_ERROR.OFFLINE]: ['You seem to be offline', 'Check your internet connection and try again.'],
  [ENGLISH_UI_ERROR.FAILED]: ['Something went wrong', 'English lessons could not be loaded.'],
});

function uiError(kind, { canRetry = false, clearContent = false, action = null } = {}) {
  const [title, message] = ERROR_COPY[kind];
  return Object.freeze({ status: 'error', kind, title, message, canRetry, clearContent, action });
}

/**
 * Maps a failed read to an explicit UI state, or null for an aborted request
 * (navigation away), which must not be shown.
 * - canRetry: offer "Try again" (bounded by MAX_RETRIES).
 * - clearContent: drop any lesson data on screen (access lost or resource hidden).
 * - action: 'sign_in' (future auth layer) or 'restart' (back to the chapter list).
 * Display text is fixed here; server messages are never shown.
 */
export function errorState(error) {
  if (error?.name === 'AbortError') return null;
  if (!(error instanceof EnglishReadError)) return uiError(ENGLISH_UI_ERROR.FAILED);

  switch (error.category) {
    case ENGLISH_READ_ERROR.AUTHENTICATION:
      return uiError(ENGLISH_UI_ERROR.SIGN_IN_REQUIRED, { clearContent: true, action: 'sign_in' });
    case ENGLISH_READ_ERROR.FORBIDDEN:
      if (error.code === 'consent_required') {
        return uiError(ENGLISH_UI_ERROR.CONSENT_REQUIRED, { clearContent: true });
      }
      if (error.code === 'account_suspended') {
        return uiError(ENGLISH_UI_ERROR.ACCOUNT_SUSPENDED, { clearContent: true });
      }
      return uiError(ENGLISH_UI_ERROR.RESTRICTED, { clearContent: true });
    case ENGLISH_READ_ERROR.NOT_FOUND:
      return uiError(ENGLISH_UI_ERROR.UNAVAILABLE, { clearContent: true, action: 'restart' });
    case ENGLISH_READ_ERROR.INVALID_REQUEST:
    case ENGLISH_READ_ERROR.VALIDATION:
      return uiError(ENGLISH_UI_ERROR.INVALID_LINK, { clearContent: true, action: 'restart' });
    case ENGLISH_READ_ERROR.SERVER:
      return error.retryable
        ? uiError(ENGLISH_UI_ERROR.TEMPORARILY_UNAVAILABLE, { canRetry: true })
        : uiError(ENGLISH_UI_ERROR.SERVICE_UNAVAILABLE);
    case ENGLISH_READ_ERROR.NETWORK:
      return uiError(ENGLISH_UI_ERROR.OFFLINE, { canRetry: true });
    default:
      return uiError(ENGLISH_UI_ERROR.FAILED);
  }
}

/** Whether another retry may be offered after `attempts` retries of the same read. */
export function retryAllowed(state, attempts) {
  return Boolean(state?.canRetry) && Number.isSafeInteger(attempts) && attempts >= 0 && attempts < MAX_RETRIES;
}
