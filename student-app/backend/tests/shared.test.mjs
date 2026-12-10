import assert from 'node:assert/strict';
import test from 'node:test';
import { requireAuthenticatedActor, requireRole } from '../../supabase/functions/_shared/authorization.js';
import { errorResponse, HttpError } from '../../supabase/functions/_shared/errors.js';
import {
  contractPending,
  validateOtpRequest,
  validateParentChildLink,
  validateParentalConsent,
  validatePasswordLogin,
  validateSecondParentInvitation,
  validateSignup,
  validateStudentLinkCodeRequest,
  validateStudentOnboarding,
} from '../../supabase/functions/_shared/phase-one-validation.js';
import { readJsonObject, requireString } from '../../supabase/functions/_shared/validation.js';
import { validateContentRequest } from '../../supabase/functions/_shared/content-validation.js';
import { createLearningService } from '../../supabase/functions/_shared/learning-service.js';
import { createMockLearningRepository } from '../../supabase/functions/_shared/mock-learning-repository.js';
import { handleLearningRequest } from '../../supabase/functions/_shared/learning-handler.js';

test('request validation accepts JSON objects and rejects other content types', async () => {
  const request = new Request('http://localhost/function', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'A student' }),
  });
  assert.deepEqual(await readJsonObject(request), { name: 'A student' });

  await assert.rejects(
    readJsonObject(new Request('http://localhost/function', { method: 'POST' })),
    (error) => error instanceof HttpError && error.status === 415,
  );
});

test('request validation rejects malformed JSON, arrays, and invalid strings', async () => {
  const malformed = new Request('http://localhost/function', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  await assert.rejects(readJsonObject(malformed), { code: 'INVALID_JSON' });

  const arrayBody = new Request('http://localhost/function', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '[]',
  });
  await assert.rejects(readJsonObject(arrayBody), { code: 'INVALID_BODY' });
  assert.equal(requireString('  name  ', 'name'), 'name');
  assert.throws(() => requireString(' ', 'name'), { code: 'INVALID_FIELD' });
});

test('authorization requires a trusted authenticated actor and allowed role', () => {
  const actor = { userId: 'verified-user', role: 'parent' };
  assert.equal(requireAuthenticatedActor(actor), actor);
  assert.equal(requireRole(actor, ['parent']).userId, 'verified-user');
  assert.throws(() => requireAuthenticatedActor(null), { status: 401 });
  assert.throws(() => requireRole(actor, ['student']), { status: 403 });
});

test('error responses follow the shared API error envelope', async () => {
  const response = errorResponse(new HttpError(400, 'INVALID_FIELD', 'Invalid field.'));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: { code: 'INVALID_FIELD', message: 'Invalid field.' },
  });
});

test('Edge Function validators enforce approved-scope field boundaries', () => {
  assert.deepEqual(validateOtpRequest({
    role: 'parent',
    purpose: 'signup',
    identifier: '9876543210',
  }), {
    role: 'parent',
    purpose: 'signup',
    identifier: '9876543210',
  });
  assert.deepEqual(validateSignup({
    role: 'parent',
    challengeId: 'challenge-1',
    name: 'Parent',
    phone: '9876543210',
    email: 'PARENT@example.test',
    password: 'password123',
    relationship: 'Guardian',
  }).email, 'parent@example.test');
  assert.throws(() => validateSignup({
    role: 'student',
    challengeId: 'challenge-1',
    name: 'S',
    phone: '9876543210',
  }), { code: 'INVALID_FIELD', details: { field: 'name' } });
  assert.throws(() => validateSignup({
    role: 'parent',
    challengeId: 'challenge-1',
    name: 'Parent',
    phone: '9876543210',
    email: 'parent@example.test',
    password: 'password',
    relationship: 'Guardian',
  }), { details: { field: 'password' } });
  assert.throws(() => validatePasswordLogin({
    identifier: 'bad',
    password: 'password123',
  }), { code: 'INVALID_FIELD' });
  assert.deepEqual(validateStudentOnboarding({
    name: 'Student',
    classLevel: 5,
    educationBoard: 'State Board',
    medium: 'Telugu',
    preferredLanguage: 'English',
    interests: ['Reading'],
  }).classLevel, 5);
  assert.throws(() => validateStudentOnboarding({
    name: 'Student',
    classLevel: 4,
    educationBoard: 'State Board',
    medium: 'Telugu',
    preferredLanguage: 'English',
    interests: ['Reading'],
  }), { details: { field: 'classLevel' } });
  assert.deepEqual(validateParentChildLink({
    linkCode: 'code-from-child',
    relationship: 'Parent',
  }).linkCode, 'code-from-child');
  assert.deepEqual(validateStudentLinkCodeRequest({}), {});
  assert.throws(() => validateStudentLinkCodeRequest({ childId: 'not-approved' }), {
    code: 'INVALID_FIELD',
  });
  assert.deepEqual(validateSecondParentInvitation({
    linkRequestId: 'link-1',
    identifier: 'SECOND@example.test',
  }), {
    linkRequestId: 'link-1',
    identifier: 'second@example.test',
  });
  assert.throws(() => validateSecondParentInvitation({
    linkRequestId: 'link-1',
    identifier: 'bad-contact',
  }), { code: 'INVALID_FIELD' });
  assert.throws(() => validateParentalConsent({
    linkRequestId: 'link-1',
    accepted: false,
  }), { details: { field: 'accepted' } });
});

test('pending API integrations report an explicit 501 contract error', async () => {
  const response = errorResponse(contractPending('Student onboarding'));
  assert.equal(response.status, 501);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'API_CONTRACT_PENDING',
      message: 'Student onboarding is unavailable until the database owner approves the API contract.',
    },
  });
});

test('content Edge Function contract accepts read-only resources without assuming a schema', () => {
  assert.equal(validateContentRequest(new URL('https://example.test?resource=boards')), 'boards');
  assert.equal(
    validateContentRequest(new URL('https://example.test?resource=subjects&boardId=cbse&classLevel=8')),
    'subjects',
  );
  assert.equal(
    validateContentRequest(new URL('https://example.test?resource=lesson&conceptId=rational-numbers&languageId=en')),
    'lesson',
  );
  assert.throws(
    () => validateContentRequest(new URL('https://example.test?resource=chapters&boardId=cbse&classLevel=11&subjectId=mathematics')),
    { status: 400, code: 'INVALID_FIELD' },
  );
  assert.throws(
    () => validateContentRequest(new URL('https://example.test?resource=boards&write=true')),
    { status: 400, code: 'INVALID_FIELD' },
  );
});

test('learning quizzes hide answers until submission and compute mastery from submitted attempts', () => {
  const repository = createMockLearningRepository();
  let nextId = 1;
  const service = createLearningService(repository, {
    createId: () => `test-attempt-${nextId++}`,
    now: () => '2025-01-01T00:00:00.000Z',
  });

  assert.deepEqual(service.getQuizOptions('rational-numbers'), [
    { difficulty: 'easy', questionCount: 3 },
    { difficulty: 'medium', questionCount: 3 },
    { difficulty: 'hard', questionCount: 2 },
  ]);
  assert.throws(() => service.getQuizOptions('unpublished-content-preview'), {
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });

  const quiz = service.startQuiz({ conceptId: 'linear-equations', difficulty: 'easy' });
  assert.equal(quiz.questionCount, 3);
  assert.equal('answer' in quiz.questions[0], false);
  const incorrect = service.checkQuizAnswer({
    attemptId: quiz.attemptId,
    questionId: quiz.questions[0].id,
    answer: '9',
  });
  assert.equal(incorrect.correct, false);
  assert.equal('correctAnswer' in incorrect, false);
  const correct = service.checkQuizAnswer({
    attemptId: quiz.attemptId,
    questionId: quiz.questions[0].id,
    answer: '8',
  });
  assert.equal(correct.correct, true);
  const score = service.submitQuiz({
    attemptId: quiz.attemptId,
    answers: quiz.questions.map((question, index) => ({
      questionId: question.id,
      answer: index === 0 ? '8' : '',
    })),
  });
  assert.equal(score.correctCount, 1);
  assert.equal(score.scorePercent, 33);
  assert.equal(score.results[0].correct, true);
  assert.equal(score.mastery.masteryPercent, 33);
  assert.equal(score.mastery.level, 'starting');
  assert.throws(() => service.submitQuiz({
    attemptId: quiz.attemptId,
    answers: [],
  }), { status: 409, code: 'QUIZ_ALREADY_SUBMITTED' });

  const secondQuiz = service.startQuiz({ conceptId: 'linear-equations', difficulty: 'easy' });
  const correctAnswers = secondQuiz.questions.map((question, index) => ({
    questionId: question.id,
    answer: ['x = 8', '8', '7'][index],
  }));
  const secondScore = service.submitQuiz({
    attemptId: secondQuiz.attemptId,
    answers: correctAnswers,
  });
  assert.equal(secondScore.correctCount, 3);
  assert.equal(secondScore.mastery.masteryPercent, 67);
  assert.equal(secondScore.mastery.quizAttempts, 2);
  assert.equal(service.listActivities('linear-equations').filter((item) => (
    item.type === 'quiz-submitted'
  )).length, 2);
});

test('video progress records activity, keeps the furthest position, and requires the lesson end to complete', () => {
  const repository = createMockLearningRepository();
  const service = createLearningService(repository, {
    createId: (() => {
      let nextId = 1;
      return () => `video-event-${nextId++}`;
    })(),
    now: () => '2025-01-01T00:00:00.000Z',
  });

  assert.deepEqual(service.getConceptProgress('rational-numbers'), {
    mastery: {
      conceptId: 'rational-numbers',
      masteryPercent: 0,
      level: 'not-assessed',
      quizAttempts: 0,
      correctCount: 0,
      questionCount: 0,
    },
    videoProgress: null,
  });
  const saved = service.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 120,
    event: 'progress',
  });
  assert.equal(saved.progressPercent, 67);
  assert.equal(saved.completed, false);
  const rewound = service.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 60,
    event: 'progress',
  });
  assert.equal(rewound.positionSeconds, 60);
  assert.equal(rewound.progressPercent, 67);
  assert.throws(() => service.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 179,
    event: 'completed',
  }), { status: 400, code: 'INVALID_FIELD' });
  const completed = service.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 180,
    event: 'completed',
  });
  assert.equal(completed.completed, true);
  assert.equal(completed.progressPercent, 100);
  assert.deepEqual(service.listActivities('rational-numbers').map(({ type }) => type), [
    'video-completed',
    'video-progress',
    'video-progress',
  ]);
});

test('learning Edge handler validates operation inputs and returns the shared envelopes', async () => {
  const service = createLearningService(createMockLearningRepository(), {
    createId: () => 'edge-attempt-1',
  });
  const optionsResponse = await handleLearningRequest(new Request(
    'https://example.test/functions/v1/learning?operation=quiz-options&conceptId=rational-numbers',
  ), service);
  assert.equal(optionsResponse.status, 200);
  assert.equal((await optionsResponse.json()).data.length, 3);

  const startResponse = await handleLearningRequest(new Request(
    'https://example.test/functions/v1/learning',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'start-quiz',
        conceptId: 'linear-equations',
        difficulty: 'easy',
      }),
    },
  ), service);
  const quiz = (await startResponse.json()).data;
  assert.equal(startResponse.status, 200);
  assert.equal('answer' in quiz.questions[0], false);

  const checkResponse = await handleLearningRequest(new Request(
    `https://example.test/functions/v1/learning?attemptId=${quiz.attemptId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'check-answer',
        questionId: quiz.questions[0].id,
        answer: 'wrong',
      }),
    },
  ), service);
  assert.deepEqual((await checkResponse.json()).data.correct, false);

  const correctCheckResponse = await handleLearningRequest(new Request(
    `https://example.test/functions/v1/learning?attemptId=${quiz.attemptId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'check-answer',
        questionId: quiz.questions[0].id,
        answer: 'x = 8',
      }),
    },
  ), service);
  const checkedAnswer = (await correctCheckResponse.json()).data;
  assert.equal(checkedAnswer.correct, true);
  assert.equal('correctAnswer' in checkedAnswer, false);

  const invalidCheckResponse = await handleLearningRequest(new Request(
    `https://example.test/functions/v1/learning?attemptId=${quiz.attemptId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'check-answer',
        questionId: quiz.questions[0].id,
        answer: '',
      }),
    },
  ), service);
  assert.equal(invalidCheckResponse.status, 400);
  assert.equal((await invalidCheckResponse.json()).error.code, 'INVALID_FIELD');

  const submitResponse = await handleLearningRequest(new Request(
    `https://example.test/functions/v1/learning?attemptId=${quiz.attemptId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'submit-quiz',
        answers: quiz.questions.map((question) => ({
          questionId: question.id,
          answer: 'x = 8',
        })),
      }),
    },
  ), service);
  const submitted = (await submitResponse.json()).data;
  assert.equal(submitResponse.status, 200);
  assert.equal(submitted.correctCount, 2);

  const invalidResponse = await handleLearningRequest(new Request(
    'https://example.test/functions/v1/learning?operation=concept-progress&conceptId=missing-concept',
  ), service);
  assert.equal(invalidResponse.status, 404);
  assert.equal((await invalidResponse.json()).error.code, 'CONTENT_NOT_FOUND');

  const invalidBodyResponse = await handleLearningRequest(new Request(
    'https://example.test/functions/v1/learning',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'video-progress',
        conceptId: 'rational-numbers',
        positionSeconds: 181,
        event: 'progress',
      }),
    },
  ), service);
  assert.equal(invalidBodyResponse.status, 400);
  assert.equal((await invalidBodyResponse.json()).error.code, 'INVALID_FIELD');
});
