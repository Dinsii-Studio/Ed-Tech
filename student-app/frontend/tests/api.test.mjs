import assert from 'node:assert/strict';
import test from 'node:test';
import { getRuntimeConfig } from '../src/config/env.js';
import { ApiError, createApiClient } from '../src/services/api/client.js';
import { mockAdapter } from '../src/services/api/mock-adapter.js';
import {
  validateOtpRequest,
  validateParentalConsent,
  validatePasswordLogin,
  validateSecondParentInvitation,
  validateSignup,
  validateStudentLinkCodeRequest,
  validateStudentOnboarding,
} from '../src/services/api/phase-one-contracts.js';

test('runtime configuration defaults safely to mock mode', () => {
  assert.deepEqual(getRuntimeConfig(undefined), {
    apiMode: 'mock',
    apiBaseUrl: '',
  });
});

test('runtime configuration rejects secrets and insecure remote API URLs', () => {
  assert.throws(() => getRuntimeConfig({ serviceRoleKey: 'not-allowed' }), {
    name: 'TypeError',
  });
  assert.throws(() => getRuntimeConfig({
    apiMode: 'http',
    apiBaseUrl: 'http://api.example.test',
  }), {
    name: 'TypeError',
  });
  assert.throws(() => getRuntimeConfig({
    apiMode: 'http',
    apiBaseUrl: 'https://user:password@api.example.test',
  }), {
    name: 'TypeError',
  });
});

test('mock API returns a data envelope for the health contract', async () => {
  const api = createApiClient();
  assert.deepEqual(await api.get('/api/v1/health'), { status: 'ok' });
});

test('unconfigured mock endpoints fail explicitly', async () => {
  const api = createApiClient({ adapter: mockAdapter });
  await assert.rejects(api.get('/api/v1/not-configured'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    assert.equal(error.code, 'MOCK_ENDPOINT_NOT_CONFIGURED');
    return true;
  });
});

test('API client rejects protocol-relative request paths', async () => {
  const api = createApiClient();
  await assert.rejects(api.get('//other.example/api/v1/health'), {
    name: 'TypeError',
  });
});

test('API client rejects successful responses outside the data envelope', async () => {
  const api = createApiClient({
    adapter: async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }),
  });
  await assert.rejects(api.get('/api/v1/health'), {
    name: 'ApiError',
    code: 'INVALID_RESPONSE',
  });
});

test('provisional contracts validate auth, onboarding, and consent inputs', () => {
  assert.deepEqual(validateOtpRequest({
    role: 'student',
    purpose: 'signup',
    identifier: '9876543210',
  }), {
    role: 'student',
    purpose: 'signup',
    identifier: '9876543210',
  });
  assert.deepEqual(validateOtpRequest({
    role: 'parent',
    purpose: 'password-reset',
    identifier: 'parent@example.test',
  }).identifier, 'parent@example.test');
  assert.throws(() => validateSignup({
    role: 'parent',
    challengeId: 'challenge-1',
    name: 'Parent',
    phone: '9876543210',
    email: 'parent@example.test',
    password: 'password',
    relationship: 'Guardian',
  }), { code: 'INVALID_FIELD', field: 'password' });
  assert.throws(() => validateOtpRequest({
    role: 'mentor',
    purpose: 'signup',
    identifier: '9876543210',
  }), { code: 'INVALID_FIELD', field: 'role' });
  assert.throws(() => validatePasswordLogin({
    identifier: 'not-an-identifier',
    password: 'password123',
  }), { code: 'INVALID_FIELD', field: 'identifier' });
  assert.deepEqual(validateStudentOnboarding({
    name: 'Student',
    classLevel: '10',
    educationBoard: 'CBSE',
    medium: 'English',
    preferredLanguage: 'Hindi',
    interests: ['Maths', 'Drawing'],
  }).classLevel, 10);
  assert.throws(() => validateStudentOnboarding({
    name: 'Student',
    classLevel: 11,
    educationBoard: 'CBSE',
    medium: 'English',
    preferredLanguage: 'Hindi',
    interests: ['Maths'],
  }), { code: 'INVALID_FIELD', field: 'classLevel' });
  assert.throws(() => validateParentalConsent({
    linkRequestId: 'mock-link-1',
    accepted: false,
  }), { code: 'INVALID_FIELD', field: 'accepted' });
  assert.deepEqual(validateStudentLinkCodeRequest({}), {});
  assert.deepEqual(validateSecondParentInvitation({
    linkRequestId: 'mock-link-1',
    identifier: 'SECOND@example.test',
  }), {
    linkRequestId: 'mock-link-1',
    identifier: 'second@example.test',
  });
  assert.throws(() => validateSecondParentInvitation({
    linkRequestId: 'mock-link-1',
    identifier: 'not-a-contact',
  }), { code: 'INVALID_FIELD', field: 'identifier' });
});

test('mock OTP signup requires verification and never returns a real session', async () => {
  const api = createApiClient({ adapter: mockAdapter });
  const challenge = await api.post('/api/v1/auth/otp/request', {
    role: 'student',
    purpose: 'signup',
    identifier: '9876543210',
  });
  await assert.rejects(api.post('/api/v1/auth/otp/verify', {
    challengeId: challenge.challengeId,
    code: '9999',
  }), (error) => error instanceof ApiError && error.code === 'OTP_INVALID');

  const verified = await api.post('/api/v1/auth/otp/verify', {
    challengeId: challenge.challengeId,
    code: '1234',
  });
  assert.deepEqual(verified, { verified: true, role: 'student', status: 'mock-only' });
  const signup = await api.post('/api/v1/auth/signup', {
    role: 'student',
    challengeId: challenge.challengeId,
    name: 'Student',
    phone: '9876543210',
  });
  assert.deepEqual(signup, { status: 'mock-only', role: 'student' });
  assert.equal('accessToken' in signup, false);
});

test('mock onboarding and parent child-link/consent flows are explicitly non-persistent', async () => {
  const api = createApiClient({ adapter: mockAdapter });
  assert.deepEqual(await api.post('/api/v1/students/onboarding', {
    name: 'Student',
    classLevel: 8,
    educationBoard: 'CBSE',
    medium: 'English',
    preferredLanguage: 'Hindi',
    interests: ['Space'],
  }), { status: 'mock-only' });
  const studentLink = await api.post('/api/v1/students/link-codes', {});
  assert.equal(studentLink.status, 'mock-only');
  assert.match(studentLink.linkCode, /^mock-student-link-/);
  const link = await api.post('/api/v1/parents/child-links', {
    linkCode: studentLink.linkCode,
    relationship: 'Guardian',
  });
  assert.equal(link.status, 'mock-only');
  assert.deepEqual(await api.post('/api/v1/parents/consents', {
    linkRequestId: link.linkRequestId,
    accepted: true,
  }), { status: 'mock-only' });
  await assert.rejects(api.post('/api/v1/parents/consents', {
    linkRequestId: link.linkRequestId,
    accepted: true,
  }), { code: 'LINK_REQUEST_NOT_FOUND' });
});

test('parent signup and second-parent invitation require verified, consented mock flows', async () => {
  const api = createApiClient({ adapter: mockAdapter });
  const challenge = await api.post('/api/v1/auth/otp/request', {
    role: 'parent',
    purpose: 'signup',
    identifier: '9876543210',
  });
  await api.post('/api/v1/auth/otp/verify', {
    challengeId: challenge.challengeId,
    code: '1234',
  });
  assert.deepEqual(await api.post('/api/v1/auth/signup', {
    role: 'parent',
    challengeId: challenge.challengeId,
    name: 'Parent One',
    phone: '9876543210',
    email: 'parent@example.test',
    password: 'secure123',
    relationship: 'Mother',
  }), { status: 'mock-only', role: 'parent' });

  const studentLink = await api.post('/api/v1/students/link-codes', {});
  await assert.rejects(api.post('/api/v1/parents/child-links', {
    linkCode: 'unissued-link-code',
    relationship: 'Guardian',
  }), { code: 'LINK_CODE_INVALID' });
  const link = await api.post('/api/v1/parents/child-links', {
    linkCode: studentLink.linkCode,
    relationship: 'Mother',
  });
  await assert.rejects(api.post('/api/v1/parents/invitations', {
    linkRequestId: link.linkRequestId,
    identifier: 'second@example.test',
  }), { code: 'CONSENT_REQUIRED' });
  await api.post('/api/v1/parents/consents', {
    linkRequestId: link.linkRequestId,
    accepted: true,
  });
  const invitation = await api.post('/api/v1/parents/invitations', {
    linkRequestId: link.linkRequestId,
    identifier: 'second@example.test',
  });
  assert.equal(invitation.status, 'mock-only');
  assert.equal(invitation.delivery, 'mock');
  assert.equal('identifier' in invitation, false);
  await assert.rejects(api.post('/api/v1/parents/invitations', {
    linkRequestId: link.linkRequestId,
    identifier: 'second@example.test',
  }), { code: 'CONSENT_REQUIRED' });
});
