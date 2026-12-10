import { errorResponse } from '../_shared/http.js';
import { HttpError } from '../_shared/errors.js';
import { readJsonObject } from '../_shared/validation.js';
import {
  contractPending,
  validateOtpRequest,
  validateOtpVerification,
  validatePasswordLogin,
  validateSignup,
} from '../_shared/phase-one-validation.js';

Deno.serve(async (request: Request) => {
  try {
    if (request.method !== 'POST') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.');
    }

    const body = await readJsonObject(request);
    switch (body.operation) {
      case 'request-otp':
        validateOtpRequest(body);
        throw contractPending('Authentication');
      case 'verify-otp':
        validateOtpVerification(body);
        throw contractPending('OTP verification');
      case 'signup':
        validateSignup(body);
        throw contractPending('Signup');
      case 'password-login':
        validatePasswordLogin(body);
        throw contractPending('Password login');
      default:
        throw new HttpError(400, 'INVALID_OPERATION', 'A supported authentication operation is required.');
    }
  } catch (error) {
    return errorResponse(error);
  }
});
