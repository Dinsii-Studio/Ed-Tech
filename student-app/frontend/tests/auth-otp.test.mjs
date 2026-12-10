import assert from 'node:assert/strict';
import test from 'node:test';
import { phaseOneApi } from '../src/services/api/phase-one.js';
import { verifyOtpAndResolveDestination } from '../src/features/auth/otp-verification.js';
import {
  MOCK_OTP_CODE,
  appDestinations,
  childAccountIdFor,
  createMockSessionStore,
  guardAppRoute,
} from '../src/services/auth/mock-session.js';

const GET_DETAILS = '/frontend/src/features/onboarding/get-detailes-ui.html';
const LOGIN_PAGE = 'http://localhost:5500/frontend/src/features/auth/login-ui.html#otp';
const APP_PAGE = 'http://localhost:5500/frontend/index.html#/student/today';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

async function startFlow(role, purpose, signup) {
  const identifier = '9876543210';
  const { challengeId } = await phaseOneApi.requestOtp({ role, purpose, identifier });
  return { role, purpose, identifier, challengeId, signup };
}

const studentSignup = { name: 'Asha', phone: '9876543210' };
const parentSignup = {
  name: 'Parent One',
  email: 'parent@example.test',
  phone: '9876543210',
  password: 'secure123',
  relationship: 'Mother',
};

/** Resolves a login-page-relative destination the way the browser would. */
function resolvedPath(destination) {
  const url = new URL(destination, LOGIN_PAGE);
  return `${url.pathname}${url.search}${url.hash}`;
}

test('the fixed mock OTP is 1234', () => {
  assert.equal(MOCK_OTP_CODE, '1234');
});

test('1. OTP 1234 succeeds for a student', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('student', 'login');
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.ok(destination);
  assert.equal(session.get().role, 'student');
});

test('2. OTP 1234 succeeds for a parent', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('parent', 'login');
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.ok(destination);
  assert.equal(session.get().role, 'parent');
});

for (const role of ['student', 'parent']) {
  const number = role === 'student' ? 3 : 4;
  test(`${number}. incorrect ${role} OTPs are rejected with a clear message`, async () => {
    for (const code of ['1111', '0000', '4321', '9999']) {
      const session = createMockSessionStore(memoryStorage());
      const flow = await startFlow(role, 'login');
      await assert.rejects(
        verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code }),
        (error) => {
          assert.equal(error.code, 'OTP_INVALID');
          assert.match(error.message, /^Incorrect OTP/);
          return true;
        },
      );
    }
  });
}

test('5. incorrect OTP does not navigate or sign in, and the user can retry with 1234', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('student', 'login');
  let destination = null;
  await assert.rejects(async () => {
    destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '4321' });
  });
  assert.equal(destination, null);
  assert.equal(session.get(), null);

  destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.equal(resolvedPath(destination), GET_DETAILS);
});

test('incomplete or expired OTP requests are rejected before any navigation', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('parent', 'login');
  await assert.rejects(
    verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '12' }),
    /all four digits/,
  );
  await assert.rejects(
    verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow: null, code: '1234' }),
    /expired/,
  );
  assert.equal(session.get(), null);
});

test('6. a returning student who finished Get Details goes straight to Today', async () => {
  const session = createMockSessionStore(memoryStorage());
  await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('student', 'signup', studentSignup), code: '1234',
  });
  session.completeSetup('student', { displayName: 'Asha', classLabel: 'Class 7', avatar: { emoji: '🦊' } });
  session.clear(); // log out

  const destination = await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('student', 'login'), code: '1234',
  });
  assert.equal(resolvedPath(destination), '/frontend/index.html#/student/today');
  assert.equal(guardAppRoute('/student/today', session.get()), null);
  assert.equal(session.studentAccount().profile.classLabel, 'Class 7');
});

test('6b. a returning student with unfinished Get Details resumes onboarding', async () => {
  const session = createMockSessionStore(memoryStorage());
  await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('student', 'signup', studentSignup), code: '1234',
  });
  session.saveStudentDraft({ step: 'school', answers: { name: 'Asha', cls: 7 } });
  session.clear();

  const destination = await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('student', 'login'), code: '1234',
  });
  assert.equal(resolvedPath(destination), GET_DETAILS);
  assert.equal(guardAppRoute('/student/today', session.get()), appDestinations.studentOnboarding);
  assert.equal(session.studentAccount().draft.step, 'school');
});

test('7. parent OTP login opens Get Details for a separate child account', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('parent', 'login');
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.equal(resolvedPath(destination), GET_DETAILS);
  assert.equal(session.get().role, 'parent');
  assert.equal(guardAppRoute('/parent/overview', session.get()), null);
  // Parents still cannot open student routes as themselves.
  assert.equal(guardAppRoute('/student/today', session.get()), appDestinations.parentHome);

  session.saveStudentDraft({ step: 'school', answers: {} });
  assert.equal(session.studentAccount().id, childAccountIdFor('9876543210'));
  assert.equal(session.studentAccount().draft.step, 'school');

  const child = session.openChildAccount({ displayName: 'Diya', classLabel: 'Class 6', avatar: { emoji: '🐼' } });
  assert.equal(child.role, 'student');
  assert.equal(child.accountId, childAccountIdFor('9876543210'));
  assert.equal(child.createdByParentId, '9876543210');
  assert.equal(session.get().parentId, undefined);
  assert.equal(guardAppRoute('/student/today', session.get()), null);
  assert.equal(guardAppRoute('/parent/overview', session.get()), appDestinations.studentHome);
  assert.equal(session.studentAccount().profile.parentId, '9876543210');
});

test('8. student signup opens Get Details and cannot skip it', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('student', 'signup', studentSignup);
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.equal(resolvedPath(destination), GET_DETAILS);
  assert.equal(session.get().setupComplete, false);
  assert.equal(session.studentAccount().name, 'Asha');
  assert.equal(guardAppRoute('/student/today', session.get()), appDestinations.studentOnboarding);

  session.saveStudentDraft({ step: 'avatar', answers: {} });
  session.completeSetup('student', { displayName: 'Asha', classLabel: 'Class 7', avatar: { emoji: '🦊' } });
  assert.equal(guardAppRoute('/student/today', session.get()), null);
  const account = session.studentAccount();
  assert.equal(account.onboardingComplete, true);
  assert.equal(account.draft, null);
});

test('9. parent signup goes to setup and needs consent before the dashboard', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('parent', 'signup', parentSignup);
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.equal(resolvedPath(destination), '/frontend/src/features/auth/parent-setup.html?mode=signup');
  assert.equal(guardAppRoute('/parent/overview', session.get()), appDestinations.parentSetup);

  // Child linking then consent, as parent-setup.js performs them.
  const { linkCode } = await phaseOneApi.createStudentLinkCode();
  const { linkRequestId } = await phaseOneApi.requestParentChildLink({ linkCode, relationship: 'Mother' });
  assert.equal(guardAppRoute('/parent/overview', session.get()), appDestinations.parentSetup);
  await phaseOneApi.recordParentalConsent({ linkRequestId, accepted: true });
  session.completeSetup('parent');
  assert.equal(guardAppRoute('/parent/overview', session.get()), null);
});

test('10. student and parent routes are isolated', async () => {
  const student = createMockSessionStore(memoryStorage());
  student.start({ role: 'student', purpose: 'login' });
  const parent = createMockSessionStore(memoryStorage());
  parent.start({ role: 'parent', purpose: 'login' });

  for (const path of ['/parent/overview', '/parent/children', '/parent/progress']) {
    assert.equal(guardAppRoute(path, student.get()), appDestinations.studentHome);
  }
  for (const path of ['/student/today', '/student/learn', '/student/profile']) {
    assert.equal(guardAppRoute(path, parent.get()), appDestinations.parentHome);
  }
  // Signed-out visitors are sent to the matching login screen.
  assert.equal(guardAppRoute('/student/today', null), appDestinations.studentLogin);
  assert.equal(guardAppRoute('/parent/overview', null), appDestinations.parentLogin);
  // Completing setup for the wrong role changes nothing.
  assert.equal(student.completeSetup('parent'), null);
});

test('a new verification replaces the previous role so sessions never mix', async () => {
  const session = createMockSessionStore(memoryStorage());
  await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow: await startFlow('student', 'login'), code: '1234' });
  await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow: await startFlow('parent', 'login'), code: '1234' });
  assert.equal(session.get().role, 'parent');
  assert.equal(guardAppRoute('/student/today', session.get()), appDestinations.parentHome);
  session.clear();
  assert.equal(session.get(), null);
});

test('password reset verification does not sign anyone in', async () => {
  const session = createMockSessionStore(memoryStorage());
  const flow = await startFlow('parent', 'password-reset');
  const destination = await verifyOtpAndResolveDestination({ api: phaseOneApi, session, flow, code: '1234' });
  assert.match(destination, /account-result\.html/);
  assert.equal(session.get(), null);
});

test('corrupt stored sessions are ignored rather than trusted', () => {
  const storage = memoryStorage();
  const session = createMockSessionStore(storage);
  storage.setItem('dinsii.mock.session', '{not json');
  assert.equal(session.get(), null);
  storage.setItem('dinsii.mock.session', JSON.stringify({ role: 'admin', setupComplete: true }));
  assert.equal(session.get(), null);
});

test('app-relative redirect targets resolve from index.html', () => {
  const resolve = (target) => {
    const url = new URL(target, APP_PAGE);
    return `${url.pathname}${url.search}${url.hash}`;
  };
  assert.equal(resolve(appDestinations.studentOnboarding), GET_DETAILS);
  assert.equal(resolve(appDestinations.parentSetup), '/frontend/src/features/auth/parent-setup.html?mode=signup');
  assert.equal(resolve(appDestinations.parentLogin), '/frontend/src/features/auth/login-ui.html#login');
});

test('11. parent and child are separate identities', async () => {
  const storage = memoryStorage();
  const session = createMockSessionStore(storage);
  await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('student', 'signup', studentSignup), code: '1234',
  });
  session.completeSetup('student', { displayName: 'Asha', classLabel: 'Class 7', avatar: { emoji: '🦊' } });

  // A parent signing in on the same number never gets the student's account or onboarding.
  const destination = await verifyOtpAndResolveDestination({
    api: phaseOneApi, session, flow: await startFlow('parent', 'login'), code: '1234',
  });
  assert.equal(resolvedPath(destination), GET_DETAILS);
  assert.equal(session.get().accountId, undefined);
  // The parent's Get Details fills a separate child account, never the student's.
  assert.equal(session.studentAccount(), null);
  assert.notEqual(session.saveStudentDraft({ step: 'who', answers: {} }).id, '9876543210');
  assert.equal(session.completeSetup('student', {}), null);
  assert.equal(session.openChildAccount(), null); // not finished yet
  assert.equal(guardAppRoute('/student/today', session.get()), appDestinations.parentHome);
});

test('students on different numbers keep separate onboarding status', async () => {
  const session = createMockSessionStore(memoryStorage());
  session.start({ role: 'student', purpose: 'signup', accountId: '9876543210', name: 'Asha' });
  session.completeSetup('student', { displayName: 'Asha' });
  const other = session.start({ role: 'student', purpose: 'login', accountId: '9123456780' });
  assert.equal(other.setupComplete, false);
  assert.equal(session.start({ role: 'student', purpose: 'login', accountId: '9876543210' }).setupComplete, true);
});
