import { errorResponse } from '../_shared/http.js';
import { HttpError } from '../_shared/errors.js';
import { readJsonObject } from '../_shared/validation.js';
import {
  contractPending,
  validateStudentLinkCodeRequest,
} from '../_shared/phase-one-validation.js';

Deno.serve(async (request: Request) => {
  try {
    if (request.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.');
    }

    validateStudentLinkCodeRequest(await readJsonObject(request));
    throw contractPending('Student link-code issuance');
  } catch (error) {
    return errorResponse(error);
  }
});
