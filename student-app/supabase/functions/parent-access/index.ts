import { errorResponse } from '../_shared/http.js';
import { HttpError } from '../_shared/errors.js';
import { readJsonObject } from '../_shared/validation.js';
import {
  contractPending,
  validateParentChildLink,
  validateParentalConsent,
  validateSecondParentInvitation,
} from '../_shared/phase-one-validation.js';

Deno.serve(async (request: Request) => {
  try {
    if (request.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.');
    }

    const body = await readJsonObject(request);
    switch (body.operation) {
      case 'child-link':
        validateParentChildLink(body);
        throw contractPending('Parent-child linking');
      case 'consent':
        validateParentalConsent(body);
        throw contractPending('Parental consent');
      case 'second-parent-invitation':
        validateSecondParentInvitation(body);
        throw contractPending('Second-parent invitation');
      default:
        throw new HttpError(400, 'INVALID_OPERATION', 'A supported parent-access operation is required.');
    }
  } catch (error) {
    return errorResponse(error);
  }
});
