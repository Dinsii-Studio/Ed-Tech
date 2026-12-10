/**
 * Temporary frontend-only mock session.
 *
 * This is NOT production authentication. It records which role completed mock
 * OTP verification in this browser tab (sessionStorage) so the student and
 * parent dashboards can be opened consistently and kept apart. No token is
 * issued, nothing is sent to Supabase, and anyone can edit this value in
 * devtools. Replace with the real auth session when the backend is connected.
 */

export const MOCK_OTP_CODE = '1234';
export const MOCK_SESSION_STORAGE_KEY = 'dinsii.mock.session';
export const MOCK_STUDENT_ACCOUNTS_STORAGE_KEY = 'dinsii.mock.student-accounts';

const ROLES = new Set(['student', 'parent']);

/** Destinations, relative to frontend/index.html. */
export const appDestinations = Object.freeze({
  studentHome: '#/student/today',
  parentHome: '#/parent/overview',
  studentOnboarding: './src/features/onboarding/get-detailes-ui.html',
  parentSetup: './src/features/auth/parent-setup.html?mode=signup',
  studentLogin: './src/features/auth/login-ui.html#student-login',
  parentLogin: './src/features/auth/login-ui.html#login',
  roleSelection: './src/features/auth/login-ui.html#role',
});

/** Destinations, relative to frontend/src/features/auth/login-ui.html. */
export const authDestinations = Object.freeze({
  studentHome: '../../../index.html#/student/today',
  parentHome: '../../../index.html#/parent/overview',
  studentOnboarding: '../onboarding/get-detailes-ui.html',
  parentSetup: './parent-setup.html?mode=signup',
  passwordReset: './account-result.html?role=parent&flow=password-reset',
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

/**
 * Mock registry of student accounts, keyed by the verified mobile number.
 *
 * Kept in localStorage (not sessionStorage) so a child who logs out and comes
 * back later is recognised and is not asked to repeat Get Details. Mock only:
 * replace with the real student profile/onboarding API when it is connected.
 */
export function createMockStudentAccounts(
  storage = globalThis.localStorage ?? memoryStorage(),
) {
  const readAll = () => {
    try {
      const parsed = JSON.parse(storage.getItem(MOCK_STUDENT_ACCOUNTS_STORAGE_KEY) ?? '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  };
  const writeAll = (accounts) => {
    try {
      storage.setItem(MOCK_STUDENT_ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
    } catch {
      // Storage full or blocked: the session still works for this tab.
    }
  };
  const update = (id, patch) => {
    if (!id) return null;
    const accounts = readAll();
    const next = {
      id,
      onboardingComplete: false,
      ...accounts[id],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    accounts[id] = next;
    writeAll(accounts);
    return next;
  };

  return Object.freeze({
    get: (id) => (id ? readAll()[id] ?? null : null),

    /** Registers (or recognises) a student after a verified signup or login OTP. */
    register(id, { name } = {}) {
      const existing = readAll()[id];
      return update(id, name && !existing?.onboardingComplete ? { name } : {});
    },

    /** Stores Get Details answers without finishing onboarding (resume support). */
    saveDraft(id, draft) {
      return update(id, { draft });
    },

    /** Stores the completed Get Details profile and marks onboarding finished. */
    completeOnboarding(id, profile) {
      return update(id, {
        onboardingComplete: true,
        profile,
        draft: null,
        completedAt: new Date().toISOString(),
      });
    },
  });
}

function isValidSession(value) {
  return value !== null
    && typeof value === 'object'
    && ROLES.has(value.role)
    && typeof value.setupComplete === 'boolean';
}

export function createMockSessionStore(
  storage = globalThis.sessionStorage ?? memoryStorage(),
  studentAccounts = storage === globalThis.sessionStorage ? createMockStudentAccounts() : createMockStudentAccounts(storage),
) {
  const read = () => {
    let raw;
    try {
      raw = storage.getItem(MOCK_SESSION_STORAGE_KEY);
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw);
      return isValidSession(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const write = (session) => {
    storage.setItem(MOCK_SESSION_STORAGE_KEY, JSON.stringify(session));
    return session;
  };

  return Object.freeze({
    get: read,

    /**
     * Starts a session for exactly one role, replacing any previous one so a
     * student and a parent session can never coexist in the same tab.
     * Parents: existing-account logins are treated as already set up;
     * signups must still finish linking + consent.
     * Students: setup is complete only once this student's Get Details
     * onboarding is recorded as finished, whether they signed up or logged in.
     */
    start({ role, purpose, accountId, name }) {
      if (!ROLES.has(role)) throw new TypeError('Mock session role must be student or parent.');
      let setupComplete = purpose !== 'signup';
      if (role === 'student') {
        const account = accountId ? studentAccounts.register(accountId, { name }) : null;
        setupComplete = Boolean(account?.onboardingComplete);
      }
      return write({
        role,
        purpose,
        ...(role === 'student' && accountId ? { accountId } : {}),
        ...(role === 'parent' && accountId ? { parentId: accountId } : {}),
        setupComplete,
        startedAt: new Date().toISOString(),
        mock: true,
      });
    },

    /**
     * The student account Get Details is filling in: the signed-in student's
     * own account, or, for a parent, the separate child account they create.
     */
    studentAccount() {
      return studentAccounts.get(studentAccountId(read()));
    },

    /** Saves in-progress Get Details answers for that student account. */
    saveStudentDraft(draft) {
      const id = studentAccountId(read());
      return id ? studentAccounts.saveDraft(id, draft) : null;
    },

    /**
     * Parent only: finishes the child account the parent is setting up (when
     * `profile` is given) and switches this tab to that child's own student
     * session, replacing the parent session so the two never mix.
     */
    openChildAccount(profile) {
      const session = read();
      const childId = studentAccountId(session);
      if (session?.role !== 'parent' || !childId) return null;
      if (profile) {
        studentAccounts.completeOnboarding(childId, { ...profile, parentId: session.parentId });
      }
      if (!studentAccounts.get(childId)?.onboardingComplete) return null;
      return write({
        role: 'student',
        purpose: 'parent-created',
        accountId: childId,
        createdByParentId: session.parentId,
        setupComplete: true,
        startedAt: new Date().toISOString(),
        mock: true,
      });
    },

    /**
     * Marks first-time setup finished for the given role only. For a student,
     * `profile` (the completed Get Details answers) is saved to their account.
     */
    completeSetup(role, profile) {
      const session = read();
      if (!session || session.role !== role) return null;
      if (role === 'student') studentAccounts.completeOnboarding(session.accountId, profile ?? null);
      return write({ ...session, setupComplete: true });
    },

    clear() {
      storage.removeItem(MOCK_SESSION_STORAGE_KEY);
    },
  });
}

/** Child accounts a parent creates get their own id, never the parent's. */
export function childAccountIdFor(parentId) {
  return parentId ? `parent-${parentId}-child` : null;
}

function studentAccountId(session) {
  if (session?.role === 'student') return session.accountId ?? null;
  if (session?.role === 'parent') return childAccountIdFor(session.parentId);
  return null;
}

export const mockSession = createMockSessionStore();

/**
 * Where a successfully verified OTP flow goes next (relative to login-ui.html).
 * Students go by their onboarding status (`setupComplete` of the new session),
 * so new or unfinished students open Get Details and finished ones open Today.
 */
export function destinationAfterVerification({ role, purpose }, session = null) {
  if (purpose === 'password-reset') return authDestinations.passwordReset;
  if (role === 'student') {
    const complete = session ? session.setupComplete : purpose !== 'signup';
    return complete ? authDestinations.studentHome : authDestinations.studentOnboarding;
  }
  if (role === 'parent') {
    // Parent OTP login continues to Get Details to set up their child.
    return purpose === 'signup' ? authDestinations.parentSetup : authDestinations.studentOnboarding;
  }
  throw new TypeError('Unknown role for OTP verification.');
}

/**
 * Route guard for the hash router. Returns null to allow the route, otherwise
 * a destination relative to frontend/index.html.
 */
export function guardAppRoute(path, session) {
  const audience = path.startsWith('/student/') ? 'student'
    : path.startsWith('/parent/') ? 'parent'
      : null;
  if (!audience) return null;

  if (!session) {
    return audience === 'student' ? appDestinations.studentLogin : appDestinations.parentLogin;
  }
  if (session.role !== audience) {
    // Isolation: each role only ever lands on its own dashboard.
    return session.role === 'student' ? appDestinations.studentHome : appDestinations.parentHome;
  }
  if (!session.setupComplete) {
    return audience === 'student' ? appDestinations.studentOnboarding : appDestinations.parentSetup;
  }
  return null;
}
