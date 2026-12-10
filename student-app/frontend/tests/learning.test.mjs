import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/services/api/client.js';
import { learningApi } from '../src/services/api/learning-api.js';
import { mockLearningRepository } from '../../supabase/functions/_shared/mock-learning-repository.js';

test.beforeEach(() => {
  mockLearningRepository.reset();
});

test('mock quiz endpoints return difficulty options without leaking answers before submission', async () => {
  assert.deepEqual(await learningApi.getQuizOptions('rational-numbers'), [
    { difficulty: 'easy', questionCount: 3 },
    { difficulty: 'medium', questionCount: 3 },
    { difficulty: 'hard', questionCount: 2 },
  ]);
  const quiz = await learningApi.startQuiz({
    conceptId: 'rational-numbers',
    difficulty: 'hard',
  });
  assert.equal(quiz.questionCount, 2);
  assert.equal(quiz.questions.some((question) => 'answer' in question), false);
  assert.equal(quiz.questions.some((question) => 'correctAnswer' in question), false);
});

test('quiz submission scores answers, reveals review, updates mastery, and records an activity', async () => {
  const quiz = await learningApi.startQuiz({
    conceptId: 'linear-equations',
    difficulty: 'easy',
  });
  const incorrect = await learningApi.checkQuizAnswer(quiz.attemptId, {
    questionId: quiz.questions[0].id,
    answer: '9',
  });
  assert.equal(incorrect.correct, false);
  assert.equal('correctAnswer' in incorrect, false);
  const correct = await learningApi.checkQuizAnswer(quiz.attemptId, {
    questionId: quiz.questions[0].id,
    answer: '8',
  });
  assert.equal(correct.correct, true);
  const result = await learningApi.submitQuiz(quiz.attemptId, quiz.questions.map((question, index) => ({
    questionId: question.id,
    answer: index === 0 ? '8' : 'incorrect',
  })));
  assert.equal(result.scorePercent, 33);
  assert.equal(result.correctCount, 1);
  assert.equal(result.results[0].prompt, 'Solve x + 7 = 15.');
  assert.equal(result.results[0].correctAnswer, 'x = 8');
  assert.equal(result.mastery.masteryPercent, 33);
  assert.equal(result.mastery.level, 'starting');
  assert.equal((await learningApi.getActivities('linear-equations'))[0].type, 'quiz-submitted');
  await assert.rejects(learningApi.submitQuiz(quiz.attemptId, []), (error) => (
    error instanceof ApiError
      && error.status === 409
      && error.code === 'QUIZ_ALREADY_SUBMITTED'
  ));
});

test('video progress is tracked independently from mastery and only published lessons are available', async () => {
  const progress = await learningApi.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 90,
    event: 'progress',
  });
  assert.equal(progress.progressPercent, 50);
  assert.equal(progress.completed, false);

  const completed = await learningApi.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 180,
    event: 'completed',
  });
  assert.equal(completed.progressPercent, 100);
  assert.equal(completed.completed, true);

  const conceptProgress = await learningApi.getConceptProgress('rational-numbers');
  assert.equal(conceptProgress.videoProgress.completed, true);
  assert.equal(conceptProgress.mastery.level, 'not-assessed');
  assert.deepEqual((await learningApi.getActivities('rational-numbers'))
    .map(({ type }) => type), ['video-completed', 'video-progress']);

  await assert.rejects(learningApi.getQuizOptions('unpublished-content-preview'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
  await assert.rejects(learningApi.recordVideoProgress({
    conceptId: 'rational-numbers',
    positionSeconds: 181,
    event: 'progress',
  }), {
    name: 'ApiError',
    status: 400,
    code: 'INVALID_FIELD',
  });
});
