import { HttpError, errorResponse } from '../_shared/errors.js';
import { validateContentRequest } from '../_shared/content-validation.js';

Deno.serve((request: Request) => {
  try {
    if (request.method !== 'GET') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET is supported for learning content.');
    }

    const resource = validateContentRequest(new URL(request.url));
    throw new HttpError(
      501,
      'API_CONTRACT_PENDING',
      `Published ${resource} content is unavailable until the database owner approves the read-only API contract.`,
    );
  } catch (error) {
    return errorResponse(error);
  }
});
