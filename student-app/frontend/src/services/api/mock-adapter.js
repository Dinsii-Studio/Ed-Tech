import {
  validateOtpRequest,
  validateOtpVerification,
  validateParentChildLink,
  validateParentalConsent,
  validatePasswordLogin,
  validateSecondParentInvitation,
  validateSignup,
  validateStudentLinkCodeRequest,
  validateStudentOnboarding,
} from './phase-one-contracts.js';
import { contentData } from '../../features/learn/content-data.js';
import { validateContentQuery } from './content-contracts.js';
import { MOCK_OTP_CODE } from '../auth/mock-session.js';
import { mockLearningService } from '../../../../supabase/functions/_shared/mock-learning-repository.js';
import { HttpError } from '../../../../supabase/functions/_shared/errors.js';
import {
  validateConceptQuery,
  validateQuizAnswer,
  validateQuizSubmission,
  validateStartQuiz,
  validateVideoProgress,
} from '../../../../supabase/functions/_shared/learning-validation.js';

const challenges = new Map();
const verifiedChallenges = new Map();
const linkRequests = new Set();
const consentedLinkRequests = new Set();
const studentLinkCodes = new Map();
const studentLinkCodesStorageKey = 'dinsii.mock.student-link-codes';
let nextId = 1;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function success(data) {
  return jsonResponse({ data });
}

function failure(error, status = 400) {
  const details = error.details ?? (error.field ? { field: error.field } : undefined);
  return jsonResponse({
    error: {
      code: error.code ?? 'INVALID_REQUEST',
      message: error.message,
      ...(details ? { details } : {}),
    },
  }, status);
}

async function readBody(options) {
  if (typeof options.body !== 'string') {
    throw new TypeError('Expected a JSON request body.');
  }
  return JSON.parse(options.body);
}

function mockOnly(role) {
  return { status: 'mock-only', role };
}

function readStudentLinkCodes() {
  const storage = globalThis.sessionStorage;
  if (storage === undefined) {
    return new Map(studentLinkCodes);
  }
  const serialized = storage.getItem(studentLinkCodesStorageKey);
  if (serialized === null) {
    return new Map();
  }

  let entries;
  try {
    entries = JSON.parse(serialized);
  } catch {
    throw new TypeError('Mock student link-code storage is invalid. Clear this tab session and retry.');
  }
  if (!Array.isArray(entries) || entries.some((entry) => (
    !Array.isArray(entry)
      || entry.length !== 2
      || typeof entry[0] !== 'string'
      || !Number.isFinite(entry[1])
  ))) {
    throw new TypeError('Mock student link-code storage is invalid. Clear this tab session and retry.');
  }
  return new Map(entries);
}

function writeStudentLinkCodes(codes) {
  const storage = globalThis.sessionStorage;
  if (storage !== undefined) {
    storage.setItem(studentLinkCodesStorageKey, JSON.stringify([...codes]));
  }
  studentLinkCodes.clear();
  for (const [code, expiresAt] of codes) {
    studentLinkCodes.set(code, expiresAt);
  }
}

function contentNotFound(message = 'Published learning content was not found.') {
  return jsonResponse({
    error: {
      code: 'CONTENT_NOT_FOUND',
      message,
    },
  }, 404);
}

function rejectQueryFields(url) {
  if ([...url.searchParams.keys()].length > 0) {
    throw new HttpError(400, 'INVALID_FIELD', 'This learning request does not accept query fields.');
  }
}

function isPublishedChapter(chapter, query) {
  return chapter.published
    && chapter.boardId === query.boardId
    && chapter.classLevel === query.classLevel
    && chapter.subjectId === query.subjectId;
}

function publishedConceptsForChapter(chapterId) {
  return contentData.chapterConcepts
    .filter((relation) => relation.chapterId === chapterId && relation.published)
    .map((relation) => contentData.concepts.find((concept) => (
      concept.id === relation.conceptId && concept.published
    )))
    .filter(Boolean)
    .sort((left, right) => left.order - right.order);
}

function publishedLesson(conceptId, languageId = 'en') {
  const concept = contentData.concepts.find((item) => item.id === conceptId && item.published);
  if (!concept) {
    return null;
  }
  const hasPublishedChapterLink = contentData.chapterConcepts.some((relation) => (
    relation.conceptId === conceptId
      && relation.published
      && contentData.chapters.some((chapter) => (
        chapter.id === relation.chapterId && chapter.published
      ))
  ));
  if (!hasPublishedChapterLink) {
    return null;
  }
  const videoLesson = contentData.videoLessons.find((item) => (
    item.conceptId === conceptId && item.published
  ));
  const translation = contentData.translations.find((item) => (
    item.conceptId === conceptId && item.languageId === languageId
  ));
  if (!videoLesson || !translation || translation.status !== 'available') {
    return null;
  }
  return {
    concept,
    videoLesson,
    keyPoints: concept.keyPoints,
    questions: concept.questions,
    languages: contentData.languages.map((language) => ({
      ...language,
      translationStatus: contentData.translations.find((item) => (
        item.conceptId === conceptId && item.languageId === language.id
      ))?.status ?? 'not-available',
    })),
    selectedLanguage: languageId,
    reviewStatus: concept.reviewStatus,
  };
}

function getContent(url) {
  const { pathname } = url;

  if (pathname === '/api/v1/content/boards') {
    validateContentQuery(url, 'boards');
    return success(contentData.boards
      .filter((board) => board.published)
      .map(({ id, name }) => ({ id, name })));
  }

  if (pathname === '/api/v1/content/classes') {
    const query = validateContentQuery(url, 'classes');
    if (!contentData.boards.some((board) => board.id === query.boardId && board.published)) {
      return contentNotFound('The requested board is not available.');
    }
    return success(contentData.classes);
  }

  if (pathname === '/api/v1/content/subjects') {
    const query = validateContentQuery(url, 'subjects');
    const subjects = contentData.subjectOfferings
      .filter((item) => item.published
        && item.boardId === query.boardId
        && item.classLevel === query.classLevel)
      .map((item) => contentData.subjects.find((subject) => subject.id === item.subjectId))
      .filter(Boolean);
    return success(subjects);
  }

  if (pathname === '/api/v1/content/chapters') {
    const query = validateContentQuery(url, 'chapters');
    return success(contentData.chapters
      .filter((chapter) => isPublishedChapter(chapter, query))
      .sort((left, right) => left.order - right.order));
  }

  if (pathname === '/api/v1/content/concepts') {
    const query = validateContentQuery(url, 'concepts');
    const chapter = contentData.chapters.find((item) => (
      item.id === query.chapterId && item.published
    ));
    if (!chapter) {
      return contentNotFound();
    }
    return success(publishedConceptsForChapter(chapter.id));
  }

  if (pathname.startsWith('/api/v1/content/lessons/')) {
    const conceptId = decodeURIComponent(pathname.slice('/api/v1/content/lessons/'.length));
    const query = validateContentQuery(url, 'lesson');
    const lesson = publishedLesson(conceptId, query.languageId);
    return lesson ? success(lesson) : contentNotFound();
  }

  if (pathname === '/api/v1/content/published') {
    const query = validateContentQuery(url, 'published');
    const offering = contentData.subjectOfferings.find((item) => (
      item.published
      && item.boardId === query.boardId
      && item.classLevel === query.classLevel
      && item.subjectId === query.subjectId
    ));
    if (!offering) {
      return contentNotFound('No published learning content is available for this selection.');
    }
    const chapters = contentData.chapters
      .filter((chapter) => isPublishedChapter(chapter, query))
      .sort((left, right) => left.order - right.order);
    return success({
      board: contentData.boards.find((item) => item.id === query.boardId) ?? null,
      classLevel: query.classLevel,
      subject: contentData.subjects.find((item) => item.id === query.subjectId) ?? null,
      chapters: chapters.map((chapter) => ({
        ...chapter,
        concepts: publishedConceptsForChapter(chapter.id).map((concept) => ({
          ...concept,
          lesson: publishedLesson(concept.id),
        })),
      })),
      reviewNotice: 'Sample content — pending academic review.',
    });
  }

  return null;
}

function getLearning(url) {
  const { pathname } = url;
  const quizOptions = pathname.match(/^\/api\/v1\/learning\/concepts\/([^/]+)\/quiz-options$/);
  if (quizOptions) {
    rejectQueryFields(url);
    return success(mockLearningService.getQuizOptions(decodeURIComponent(quizOptions[1])));
  }

  const progress = pathname.match(/^\/api\/v1\/learning\/concepts\/([^/]+)\/progress$/);
  if (progress) {
    rejectQueryFields(url);
    return success(mockLearningService.getConceptProgress(decodeURIComponent(progress[1])));
  }

  if (pathname === '/api/v1/learning/activities') {
    return success(mockLearningService.listActivities(validateConceptQuery(url).conceptId));
  }
  return null;
}

export async function mockAdapter(url, options = {}) {
  if (options.method === 'GET' && url.pathname === '/api/v1/health') {
    return success({ status: 'ok' });
  }

  if (options.method === 'GET') {
    if (url.pathname.startsWith('/api/v1/learning/')) {
      try {
        return getLearning(url) ?? jsonResponse({
          error: {
            code: 'MOCK_ENDPOINT_NOT_CONFIGURED',
            message: `No mock response is configured for GET ${url.pathname}.`,
          },
        }, 404);
      } catch (error) {
        return failure(error, error.status ?? 400);
      }
    }
    if (url.pathname.startsWith('/api/v1/content/')) {
      try {
        return getContent(url) ?? jsonResponse({
          error: {
            code: 'MOCK_ENDPOINT_NOT_CONFIGURED',
            message: `No mock response is configured for GET ${url.pathname}.`,
          },
        }, 404);
      } catch (error) {
        return failure(error, 400);
      }
    }
    return jsonResponse({
      error: {
        code: 'MOCK_ENDPOINT_NOT_CONFIGURED',
        message: `No mock response is configured for GET ${url.pathname}.`,
      },
    }, 404);
  }

  if (options.method !== 'POST') {
    return failure({ code: 'METHOD_NOT_ALLOWED', message: 'Only GET and POST are supported.' }, 405);
  }

  let body;
  try {
    body = await readBody(options);
    switch (url.pathname) {
      case '/api/v1/auth/otp/request': {
        const request = validateOtpRequest(body);
        const challengeId = `mock-challenge-${nextId++}`;
        challenges.set(challengeId, {
          role: request.role,
          purpose: request.purpose,
          expiresAt: Date.now() + 300_000,
        });
        return success({ challengeId, expiresInSeconds: 300, delivery: 'mock' });
      }
      case '/api/v1/auth/otp/verify': {
        const request = validateOtpVerification(body);
        const challenge = challenges.get(request.challengeId);
        if (!challenge || challenge.expiresAt <= Date.now()) {
          challenges.delete(request.challengeId);
          return failure({
            code: 'OTP_INVALID',
            message: 'This mock verification request is missing or expired. Request a new code.',
          }, 401);
        }
        if (request.code !== MOCK_OTP_CODE) {
          // The challenge stays pending so the user can correct the code and retry.
          return failure({
            code: 'OTP_INVALID',
            message: 'Incorrect OTP. Please check the 4-digit code and try again.',
          }, 401);
        }
        challenges.delete(request.challengeId);
        verifiedChallenges.set(request.challengeId, challenge);
        return success({ verified: true, role: challenge.role, status: 'mock-only' });
      }
      case '/api/v1/auth/signup': {
        const request = validateSignup(body);
        const verified = verifiedChallenges.get(request.challengeId);
        if (!verified || verified.role !== request.role || verified.purpose !== 'signup') {
          return failure({
            code: 'VERIFICATION_REQUIRED',
            message: 'Complete mock OTP verification before signup.',
          }, 401);
        }
        verifiedChallenges.delete(request.challengeId);
        return success(mockOnly(request.role));
      }
      case '/api/v1/auth/password-login': {
        const request = validatePasswordLogin(body);
        return success(mockOnly(request.role));
      }
      case '/api/v1/students/onboarding': {
        validateStudentOnboarding(body);
        return success({ status: 'mock-only' });
      }
      case '/api/v1/students/link-codes': {
        validateStudentLinkCodeRequest(body);
        const linkCode = `mock-student-link-${nextId++}`;
        const codes = readStudentLinkCodes();
        codes.set(linkCode, Date.now() + 86_400_000);
        writeStudentLinkCodes(codes);
        return success({ status: 'mock-only', linkCode, expiresInSeconds: 86_400 });
      }
      case '/api/v1/parents/child-links': {
        const request = validateParentChildLink(body);
        const codes = readStudentLinkCodes();
        const expiresAt = codes.get(request.linkCode);
        if (!expiresAt || expiresAt <= Date.now()) {
          codes.delete(request.linkCode);
          writeStudentLinkCodes(codes);
          return failure({
            code: 'LINK_CODE_INVALID',
            message: 'This mock student link code is missing or expired. Ask the student for a new code.',
          }, 404);
        }
        codes.delete(request.linkCode);
        writeStudentLinkCodes(codes);
        const linkRequestId = `mock-link-${nextId++}`;
        linkRequests.add(linkRequestId);
        return success({ status: 'mock-only', linkRequestId });
      }
      case '/api/v1/parents/invitations': {
        const request = validateSecondParentInvitation(body);
        if (!consentedLinkRequests.has(request.linkRequestId)) {
          return failure({
            code: 'CONSENT_REQUIRED',
            message: 'Complete parent-child linking and consent before inviting another parent.',
          }, 404);
        }
        consentedLinkRequests.delete(request.linkRequestId);
        return success({
          status: 'mock-only',
          invitationId: `mock-invitation-${nextId++}`,
          delivery: 'mock',
        });
      }
      case '/api/v1/parents/consents': {
        const request = validateParentalConsent(body);
        if (!linkRequests.has(request.linkRequestId)) {
          return failure({
            code: 'LINK_REQUEST_NOT_FOUND',
            message: 'Complete the mock child-link step before consent.',
          }, 404);
        }
        linkRequests.delete(request.linkRequestId);
        consentedLinkRequests.add(request.linkRequestId);
        return success({ status: 'mock-only' });
      }
      default:
        if (url.pathname === '/api/v1/learning/quizzes') {
          rejectQueryFields(url);
          return success(mockLearningService.startQuiz(validateStartQuiz(body)));
        }
        if (url.pathname === '/api/v1/learning/activities/video-progress') {
          rejectQueryFields(url);
          return success(mockLearningService.recordVideoProgress(validateVideoProgress(body)));
        }
        const quizSubmit = url.pathname.match(/^\/api\/v1\/learning\/quizzes\/([^/]+)\/submit$/);
        if (quizSubmit) {
          rejectQueryFields(url);
          const { answers } = validateQuizSubmission(body);
          return success(mockLearningService.submitQuiz({
            attemptId: decodeURIComponent(quizSubmit[1]),
            answers,
          }));
        }
        const quizAnswer = url.pathname.match(/^\/api\/v1\/learning\/quizzes\/([^/]+)\/answers$/);
        if (quizAnswer) {
          rejectQueryFields(url);
          return success(mockLearningService.checkQuizAnswer({
            attemptId: decodeURIComponent(quizAnswer[1]),
            ...validateQuizAnswer(body),
          }));
        }
        return jsonResponse({
          error: {
            code: 'MOCK_ENDPOINT_NOT_CONFIGURED',
            message: `No mock response is configured for POST ${url.pathname}.`,
          },
        }, 404);
    }
  } catch (error) {
    return failure(error, error.status ?? 400);
  }
}
