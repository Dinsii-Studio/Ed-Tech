import { createApiClient } from './client.js';
import { mockAdapter } from './mock-adapter.js';
import {
  validateOtpRequest,
  validateOtpVerification,
  validateParentChildLink,
  validateParentalConsent,
  validatePasswordLogin,
  validateSecondParentInvitation,
  validateSignup,
  validateStudentLinkCodeRequest,
  validateStudentOnboarding,
} from './phase-one-contracts.js';

const api = createApiClient({ adapter: mockAdapter });

export const phaseOneApi = Object.freeze({
  requestOtp: (input) => api.post('/api/v1/auth/otp/request', validateOtpRequest(input)),
  verifyOtp: (input) => api.post('/api/v1/auth/otp/verify', validateOtpVerification(input)),
  signup: (input) => api.post('/api/v1/auth/signup', validateSignup(input)),
  passwordLogin: (input) => api.post('/api/v1/auth/password-login', validatePasswordLogin(input)),
  saveStudentOnboarding: (input) => api.post(
    '/api/v1/students/onboarding',
    validateStudentOnboarding(input),
  ),
  createStudentLinkCode: () => api.post(
    '/api/v1/students/link-codes',
    validateStudentLinkCodeRequest({}),
  ),
  requestParentChildLink: (input) => api.post(
    '/api/v1/parents/child-links',
    validateParentChildLink(input),
  ),
  inviteSecondParent: (input) => api.post(
    '/api/v1/parents/invitations',
    validateSecondParentInvitation(input),
  ),
  recordParentalConsent: (input) => api.post(
    '/api/v1/parents/consents',
    validateParentalConsent(input),
  ),
});
