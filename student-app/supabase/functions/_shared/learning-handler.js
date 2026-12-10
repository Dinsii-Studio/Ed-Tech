import { HttpError, errorResponse } from './errors.js';
import { jsonResponse } from './http.js';
import {
  validateConceptQuery,
  validateQuizAnswer,
  validateQuizOptionsQuery,
  validateQuizSubmission,
  validateStartQuiz,
  validateVideoProgress,
} from './learning-validation.js';
import { readJsonObject } from './validation.js';

function requireOperation(url, allowed) {
  const operations = url.searchParams.getAll('operation');
  if (operations.length !== 1 || !allowed.includes(operations[0])) {
    throw new HttpError(400, 'INVALID_OPERATION', 'A supported learning operation is required.');
  }
  return operations[0];
}

function requirePostOperation(body, allowed) {
  if (typeof body.operation !== 'string' || !allowed.includes(body.operation)) {
    throw new HttpError(400, 'INVALID_OPERATION', 'A supported learning operation is required.');
  }
  const { operation, ...payload } = body;
  return { operation, payload };
}

function validatePostQuery(url, operation) {
  const allowedFields = ['submit-quiz', 'check-answer'].includes(operation)
    ? ['attemptId']
    : [];
  for (const key of url.searchParams.keys()) {
    if (!allowedFields.includes(key)) {
      throw new HttpError(400, 'INVALID_FIELD', `${key} is not supported for this learning operation.`, { field: key });
    }
  }
}

export async function handleLearningRequest(request, service) {
  try {
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const operation = requireOperation(url, ['quiz-options', 'concept-progress', 'activities']);
      if (operation === 'quiz-options') {
        return jsonResponse(service.getQuizOptions(validateQuizOptionsQuery(url).conceptId));
      }
      const { conceptId } = validateConceptQuery(url);
      return jsonResponse(operation === 'concept-progress'
        ? service.getConceptProgress(conceptId)
        : service.listActivities(conceptId));
    }

    if (request.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET and POST are supported for learning.');
    }
    const body = await readJsonObject(request);
    const { operation, payload } = requirePostOperation(
      body,
      ['start-quiz', 'check-answer', 'submit-quiz', 'video-progress'],
    );
    validatePostQuery(url, operation);
    if (operation === 'start-quiz') {
      return jsonResponse(service.startQuiz(validateStartQuiz(payload)));
    }
    if (operation === 'check-answer') {
      const attemptId = url.searchParams.get('attemptId');
      if (url.searchParams.getAll('attemptId').length !== 1) {
        throw new HttpError(400, 'INVALID_FIELD', 'attemptId is required exactly once.', { field: 'attemptId' });
      }
      return jsonResponse(service.checkQuizAnswer({
        attemptId,
        ...validateQuizAnswer(payload),
      }));
    }
    if (operation === 'submit-quiz') {
      const attemptId = url.searchParams.get('attemptId');
      if (url.searchParams.getAll('attemptId').length !== 1) {
        throw new HttpError(400, 'INVALID_FIELD', 'attemptId is required exactly once.', { field: 'attemptId' });
      }
      const answers = validateQuizSubmission(payload).answers;
      return jsonResponse(service.submitQuiz({
        attemptId,
        answers,
      }));
    }
    return jsonResponse(service.recordVideoProgress(validateVideoProgress(payload)));
  } catch (error) {
    return errorResponse(error);
  }
}
