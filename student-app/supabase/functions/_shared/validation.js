import { HttpError } from './errors.js';

export async function readJsonObject(request) {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected an application/json request.');
  }

  let value;
  try {
    value = await request.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must contain valid JSON.');
  }

  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', 'Request body must be a JSON object.');
  }

  return value;
}

export function requireString(value, field, { minLength = 1, maxLength = 500 } = {}) {
  if (
    typeof value !== 'string'
    || value.trim().length < minLength
    || value.length > maxLength
  ) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be a valid string.`, { field });
  }

  return value.trim();
}
