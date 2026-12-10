import { errorResponse, jsonResponse } from '../_shared/http.js';
import { HttpError } from '../_shared/errors.js';

Deno.serve((request: Request) => {
  if (request.method !== 'GET') {
    return errorResponse(new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported.'));
  }

  return jsonResponse({ status: 'ok' });
});
