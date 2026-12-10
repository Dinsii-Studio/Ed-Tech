import { RequestValidationError } from './phase-one-contracts.js';

const queryFields = {
  boards: [],
  classes: ['boardId'],
  subjects: ['boardId', 'classLevel'],
  chapters: ['boardId', 'classLevel', 'subjectId'],
  concepts: ['chapterId'],
  published: ['boardId', 'classLevel', 'subjectId'],
  lesson: [],
};

function requireIdentifier(value, field) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) {
    throw new RequestValidationError(field, `${field} must be a valid content identifier.`);
  }
  return value;
}

function requireClassLevel(value) {
  const classLevel = Number(value);
  if (!Number.isInteger(classLevel) || classLevel < 5 || classLevel > 10) {
    throw new RequestValidationError('classLevel', 'classLevel must be between 5 and 10.');
  }
  return classLevel;
}

export function validateContentQuery(url, resource) {
  const fields = queryFields[resource];
  if (!fields) {
    throw new RequestValidationError('resource', 'resource is not supported.');
  }

  const allowedFields = resource === 'lesson' ? ['languageId'] : fields;
  for (const key of url.searchParams.keys()) {
    if (!allowedFields.includes(key)) {
      throw new RequestValidationError(key, `${key} is not supported for this content request.`);
    }
  }

  const query = {};
  for (const field of fields) {
    const values = url.searchParams.getAll(field);
    if (values.length !== 1 || !values[0]) {
      throw new RequestValidationError(field, `${field} is required exactly once.`);
    }
    query[field] = field === 'classLevel'
      ? requireClassLevel(values[0])
      : requireIdentifier(values[0], field);
  }

  if (resource === 'lesson') {
    const languages = url.searchParams.getAll('languageId');
    if (languages.length > 1) {
      throw new RequestValidationError('languageId', 'languageId may be provided only once.');
    }
    if (languages.length === 1) {
      query.languageId = requireIdentifier(languages[0], 'languageId');
    }
  }
  return query;
}
