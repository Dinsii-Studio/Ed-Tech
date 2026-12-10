import { HttpError } from './errors.js';

const difficulties = ['easy', 'medium', 'hard'];

function requireIdentifier(value, field) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be a valid content identifier.`, { field });
  }
  return value;
}

function normalizeAnswer(value) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/^[a-z]\s*=\s*/, '')
    .replace(/[₹°]/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .replace(/[.!?]+$/, '');
}

export function createLearningService(repository, {
  createId = (() => {
    let nextId = 1;
    return () => `mock-learning-${nextId++}`;
  })(),
  now = () => new Date().toISOString(),
} = {}) {
  function requirePublishedConcept(conceptId) {
    const id = requireIdentifier(conceptId, 'conceptId');
    const concept = repository.getPublishedConcept(id);
    if (!concept) {
      throw new HttpError(404, 'CONTENT_NOT_FOUND', 'Published learning content was not found.');
    }
    return concept;
  }

  function getQuizOptions(conceptId) {
    requirePublishedConcept(conceptId);
    return repository.getQuizOptions(conceptId);
  }

  function startQuiz({ conceptId, difficulty }) {
    requirePublishedConcept(conceptId);
    if (!difficulties.includes(difficulty)) {
      throw new HttpError(400, 'INVALID_FIELD', 'difficulty must be easy, medium, or hard.', { field: 'difficulty' });
    }
    const questions = repository.getQuizQuestions(conceptId, difficulty);
    if (questions.length === 0) {
      throw new HttpError(404, 'QUIZ_NOT_AVAILABLE', 'No quiz questions are available for this selection.');
    }

    const startedAt = now();
    const attempt = {
      id: createId(),
      conceptId,
      difficulty,
      questions,
      startedAt,
      status: 'in_progress',
    };
    repository.saveQuizAttempt(attempt);

    return {
      attemptId: attempt.id,
      conceptId,
      difficulty,
      startedAt,
      questionCount: questions.length,
      questions: questions.map(({ id, prompt }) => ({ id, prompt })),
    };
  }

  function checkQuizAnswer({ attemptId, questionId, answer }) {
    const id = requireIdentifier(attemptId, 'attemptId');
    const questionIdentifier = requireIdentifier(questionId, 'questionId');
    const attempt = repository.getQuizAttempt(id);
    if (!attempt) {
      throw new HttpError(404, 'QUIZ_ATTEMPT_NOT_FOUND', 'The quiz attempt was not found.');
    }
    if (attempt.status !== 'in_progress') {
      throw new HttpError(409, 'QUIZ_ALREADY_SUBMITTED', 'This quiz attempt has already been submitted.');
    }
    if (typeof answer !== 'string' || answer.trim().length === 0 || answer.length > 500) {
      throw new HttpError(400, 'INVALID_FIELD', 'answer must be a non-empty string of at most 500 characters.', { field: 'answer' });
    }
    const question = attempt.questions.find((item) => item.id === questionIdentifier);
    if (!question) {
      throw new HttpError(400, 'INVALID_FIELD', 'questionId is not part of this quiz attempt.', { field: 'questionId' });
    }
    return {
      attemptId: id,
      questionId: questionIdentifier,
      correct: normalizeAnswer(answer) === normalizeAnswer(question.answer),
    };
  }

  function submitQuiz({ attemptId, answers }) {
    const id = requireIdentifier(attemptId, 'attemptId');
    const attempt = repository.getQuizAttempt(id);
    if (!attempt) {
      throw new HttpError(404, 'QUIZ_ATTEMPT_NOT_FOUND', 'The quiz attempt was not found.');
    }
    if (attempt.status !== 'in_progress') {
      throw new HttpError(409, 'QUIZ_ALREADY_SUBMITTED', 'This quiz attempt has already been submitted.');
    }
    if (!Array.isArray(answers)) {
      throw new HttpError(400, 'INVALID_FIELD', 'answers must be an array.', { field: 'answers' });
    }

    const answerByQuestion = new Map();
    for (const item of answers) {
      if (
        item === null
        || typeof item !== 'object'
        || Array.isArray(item)
        || typeof item.questionId !== 'string'
        || typeof item.answer !== 'string'
        || item.answer.length > 500
      ) {
        throw new HttpError(400, 'INVALID_FIELD', 'Each answer requires a questionId and an answer of at most 500 characters.', { field: 'answers' });
      }
      if (!attempt.questions.some((question) => question.id === item.questionId)) {
        throw new HttpError(400, 'INVALID_FIELD', 'An answer references a question outside this quiz attempt.', { field: 'answers' });
      }
      if (answerByQuestion.has(item.questionId)) {
        throw new HttpError(400, 'INVALID_FIELD', 'A question may be answered only once.', { field: 'answers' });
      }
      answerByQuestion.set(item.questionId, item.answer);
    }

    const results = attempt.questions.map((question) => {
      const answer = answerByQuestion.get(question.id) ?? '';
      return {
        questionId: question.id,
        prompt: question.prompt,
        answer,
        correct: answer.length > 0
          && normalizeAnswer(answer) === normalizeAnswer(question.answer),
        correctAnswer: question.answer,
      };
    });
    const correctCount = results.filter((result) => result.correct).length;
    const submittedAt = now();
    const score = {
      correctCount,
      questionCount: results.length,
      scorePercent: Math.round((correctCount / results.length) * 100),
      submittedAt,
      results,
    };
    repository.saveQuizResult(id, score);

    return {
      attemptId: id,
      conceptId: attempt.conceptId,
      difficulty: attempt.difficulty,
      ...score,
      mastery: getMastery(attempt.conceptId),
    };
  }

  function getMastery(conceptId) {
    requirePublishedConcept(conceptId);
    const attempts = repository.listQuizResults(conceptId);
    const questionCount = attempts.reduce((total, attempt) => total + attempt.questionCount, 0);
    const correctCount = attempts.reduce((total, attempt) => total + attempt.correctCount, 0);
    const masteryPercent = questionCount === 0
      ? 0
      : Math.round((correctCount / questionCount) * 100);
    const level = questionCount === 0
      ? 'not-assessed'
      : masteryPercent >= 80
        ? 'mastered'
        : masteryPercent >= 50
          ? 'developing'
          : 'starting';

    return {
      conceptId,
      masteryPercent,
      level,
      quizAttempts: attempts.length,
      correctCount,
      questionCount,
    };
  }

  function recordVideoProgress({ conceptId, positionSeconds, event }) {
    const id = requireIdentifier(conceptId, 'conceptId');
    const concept = requirePublishedConcept(id);
    const videoLesson = repository.getPublishedVideoLesson(id);
    if (!videoLesson) {
      throw new HttpError(404, 'CONTENT_NOT_FOUND', 'Published video lesson was not found.');
    }
    if (!Number.isFinite(positionSeconds) || positionSeconds < 0 || positionSeconds > videoLesson.durationSeconds) {
      throw new HttpError(400, 'INVALID_FIELD', 'positionSeconds must be within the lesson duration.', { field: 'positionSeconds' });
    }
    if (!['progress', 'completed'].includes(event)) {
      throw new HttpError(400, 'INVALID_FIELD', 'event must be progress or completed.', { field: 'event' });
    }
    if (event === 'completed' && positionSeconds < videoLesson.durationSeconds) {
      throw new HttpError(400, 'INVALID_FIELD', 'A lesson can be completed only at its end.', { field: 'positionSeconds' });
    }

    const progress = repository.recordVideoProgress({
      activityId: createId(),
      conceptId,
      videoLessonId: videoLesson.id,
      positionSeconds,
      durationSeconds: videoLesson.durationSeconds,
      event,
      completed: event === 'completed',
      occurredAt: now(),
    });
    return { ...progress, conceptTitle: concept.lessonTitle };
  }

  function getConceptProgress(conceptId) {
    requirePublishedConcept(conceptId);
    return {
      mastery: getMastery(conceptId),
      videoProgress: repository.getVideoProgress(conceptId),
    };
  }

  function listActivities(conceptId) {
    requirePublishedConcept(conceptId);
    return repository.listActivities(conceptId);
  }

  return Object.freeze({
    getQuizOptions,
    startQuiz,
    checkQuizAnswer,
    submitQuiz,
    getMastery,
    recordVideoProgress,
    getConceptProgress,
    listActivities,
  });
}
