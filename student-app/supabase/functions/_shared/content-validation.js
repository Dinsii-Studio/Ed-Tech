import { HttpError } from './errors.js';

const resourceFields = {
  boards: [],
  classes: ['boardId'],
  subjects: ['boardId', 'classLevel'],
  chapters: ['boardId', 'classLevel', 'subjectId'],
  concepts: ['chapterId'],
  lesson: ['conceptId'],
  published: ['boardId', 'classLevel', 'subjectId'],
};

function requireIdentifier(value, field) {
  if (!value || !/^[a-z0-9-]{1,80}$/.test(value)) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be a valid content identifier.`, { field });
  }
}

export function validateContentRequest(url) {
  const resourceValues = url.searchParams.getAll('resource');
  if (resourceValues.length !== 1 || !resourceFields[resourceValues[0]]) {
    throw new HttpError(400, 'INVALID_RESOURCE', 'A supported content resource is required.');
  }

  const resource = resourceValues[0];
  const allowedFields = ['resource', ...resourceFields[resource]];
  if (resource === 'lesson') {
    allowedFields.push('languageId');
  }
  for (const key of url.searchParams.keys()) {
    if (!allowedFields.includes(key)) {
      throw new HttpError(400, 'INVALID_FIELD', `${key} is not supported for this content request.`, { field: key });
    }
  }

  for (const field of resourceFields[resource]) {
    const values = url.searchParams.getAll(field);
    if (values.length !== 1) {
      throw new HttpError(400, 'INVALID_FIELD', `${field} is required exactly once.`, { field });
    }
    if (field === 'classLevel') {
      if (!/^(5|6|7|8|9|10)$/.test(values[0])) {
        throw new HttpError(400, 'INVALID_FIELD', 'classLevel must be between 5 and 10.', { field });
      }
    } else {
      requireIdentifier(values[0], field);
    }
  }

  const languageIds = url.searchParams.getAll('languageId');
  if (languageIds.length > 1) {
    throw new HttpError(400, 'INVALID_FIELD', 'languageId may be provided only once.', { field: 'languageId' });
  }
  if (languageIds.length === 1) {
    requireIdentifier(languageIds[0], 'languageId');
  }
  return resource;
}
