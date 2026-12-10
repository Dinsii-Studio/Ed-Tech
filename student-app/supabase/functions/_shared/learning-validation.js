import { HttpError } from './errors.js';

function rejectUnknownFields(value, allowedFields) {
  for (const key of Object.keys(value)) {
    if (!allowedFields.includes(key)) {
      throw new HttpError(400, 'INVALID_FIELD', `${key} is not supported.`, { field: key });
    }
  }
}

function requireIdentifier(value, field) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be a valid identifier.`, { field });
  }
  return value;
}

export function validateQuizOptionsQuery(url) {
  const allowedFields = ['operation', 'conceptId'];
  rejectUnknownFields(Object.fromEntries(url.searchParams), allowedFields);
  const values = url.searchParams.getAll('conceptId');
  if (values.length !== 1) {
    throw new HttpError(400, 'INVALID_FIELD', 'conceptId is required exactly once.', { field: 'conceptId' });
  }
  return { conceptId: requireIdentifier(values[0], 'conceptId') };
}

export function validateConceptQuery(url) {
  const allowedFields = ['operation', 'conceptId'];
  rejectUnknownFields(Object.fromEntries(url.searchParams), allowedFields);
  const values = url.searchParams.getAll('conceptId');
  if (values.length !== 1) {
    throw new HttpError(400, 'INVALID_FIELD', 'conceptId is required exactly once.', { field: 'conceptId' });
  }
  return { conceptId: requireIdentifier(values[0], 'conceptId') };
}

export function validateStartQuiz(body) {
  rejectUnknownFields(body, ['conceptId', 'difficulty']);
  const conceptId = requireIdentifier(body.conceptId, 'conceptId');
  if (!['easy', 'medium', 'hard'].includes(body.difficulty)) {
    throw new HttpError(400, 'INVALID_FIELD', 'difficulty must be easy, medium, or hard.', { field: 'difficulty' });
  }
  return { conceptId, difficulty: body.difficulty };
}

export function validateQuizAnswer(body) {
  rejectUnknownFields(body, ['questionId', 'answer']);
  const questionId = requireIdentifier(body.questionId, 'questionId');
  if (typeof body.answer !== 'string' || body.answer.trim().length === 0 || body.answer.length > 500) {
    throw new HttpError(400, 'INVALID_FIELD', 'answer must be a non-empty string of at most 500 characters.', { field: 'answer' });
  }
  return { questionId, answer: body.answer };
}

export function validateQuizSubmission(body) {
  rejectUnknownFields(body, ['answers']);
  if (!Array.isArray(body.answers) || body.answers.length > 8) {
    throw new HttpError(400, 'INVALID_FIELD', 'answers must be an array of at most eight items.', { field: 'answers' });
  }
  return { answers: body.answers };
}

export function validateVideoProgress(body) {
  rejectUnknownFields(body, ['conceptId', 'positionSeconds', 'event']);
  const conceptId = requireIdentifier(body.conceptId, 'conceptId');
  if (!Number.isFinite(body.positionSeconds) || body.positionSeconds < 0) {
    throw new HttpError(400, 'INVALID_FIELD', 'positionSeconds must be a non-negative number.', { field: 'positionSeconds' });
  }
  if (!['progress', 'completed'].includes(body.event)) {
    throw new HttpError(400, 'INVALID_FIELD', 'event must be progress or completed.', { field: 'event' });
  }
  return {
    conceptId,
    positionSeconds: body.positionSeconds,
    event: body.event,
  };
}
