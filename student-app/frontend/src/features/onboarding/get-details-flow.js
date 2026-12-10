/*
 * Connects the original Get Details UI (get-detailes-ui.html) to the mock
 * student session. The UI itself is unchanged; this module only reads and
 * writes the page's existing globals (S, STEPS, idx, render, nm, toast) that
 * its classic <script> declares before this deferred module runs.
 *
 * - Only a signed-in student whose onboarding is unfinished may stay here.
 * - Answers are saved as a draft after every step so an unfinished
 *   onboarding resumes where it stopped.
 * - On the final Results step, "Go to my dashboard" saves the completed
 *   profile, marks onboarding complete and opens #/student/today.
 *
 * Mock only: nothing is sent to a server.
 */
/* global S, STEPS, idx:writable, render, nm, toast */
import { appDestinations, mockSession } from '../../services/auth/mock-session.js';

const APP = '../../../index.html';
const session = mockSession.get();

function leave(target) {
  window.location.replace(new URL(target, window.location.href));
}

if (session?.role === 'parent' && session.parentId) {
  // A parent fills in Get Details for their own, separate child account. If
  // that child is already set up, open the child's Today directly.
  if (mockSession.studentAccount()?.onboardingComplete) {
    mockSession.openChildAccount();
    leave(`${APP}${appDestinations.studentHome}`);
  } else {
    connect();
  }
} else if (session?.role !== 'student') {
  leave(session?.role === 'parent' ? `${APP}${appDestinations.parentHome}` : '../auth/login-ui.html#child');
} else if (session.setupComplete) {
  // Returning students who finished Get Details go straight to Today.
  leave(`${APP}${appDestinations.studentHome}`);
} else {
  connect();
}

function snapshot() {
  return JSON.parse(JSON.stringify(S));
}

function stepId() {
  return STEPS[idx]?.id ?? null;
}

function restore(saved) {
  for (const [key, value] of Object.entries(saved)) {
    const current = S[key];
    if (current && value && typeof current === 'object' && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(current, value);
    } else {
      S[key] = value;
    }
  }
}

function buildProfile() {
  const details = snapshot();
  return {
    displayName: nm(),
    name: S.name.trim(),
    nickname: S.nick.trim(),
    classLevel: S.cls || null,
    classLabel: S.cls ? `Class ${S.cls}` : '',
    avatar: { ...details.av, emoji: S.av.e },
    details,
  };
}

function connect() {
  const account = mockSession.studentAccount();
  let restarting = false;
  let finishing = false;

  // Pre-fill the name the child gave when creating their account.
  if (!S.name && account?.name) S.name = account.name;

  const saveDraft = () => {
    if (restarting || finishing) return;
    const step = stepId();
    if (!step || step === 'welcome') return;
    mockSession.saveStudentDraft({ step, answers: snapshot() });
  };

  const onResults = () => {
    const restart = document.querySelector('#rst');
    if (!restart || document.querySelector('#go-today')) return;

    // "Start over" begins a fresh onboarding rather than resuming this draft.
    const originalRestart = restart.onclick;
    restart.onclick = (event) => {
      restarting = true;
      mockSession.saveStudentDraft(null);
      originalRestart?.call(restart, event);
    };

    const toToday = document.createElement('button');
    toToday.className = 'btn pri';
    toToday.id = 'go-today';
    toToday.style.cssText = 'width:100%;margin-bottom:9px';
    toToday.textContent = 'Go to my dashboard →';
    toToday.onclick = () => {
      if (finishing) return;
      finishing = true;
      toToday.disabled = true;
      if (mockSession.get()?.role === 'parent') mockSession.openChildAccount(buildProfile());
      else mockSession.completeSetup('student', buildProfile());
      window.location.assign(new URL(`${APP}${appDestinations.studentHome}`, window.location.href));
    };
    restart.before(toToday);
  };

  // Every step change replaces #stage's children (see render()).
  new MutationObserver(() => {
    saveDraft();
    if (stepId() === 'result') onResults();
  }).observe(document.querySelector('#stage'), { childList: true });
  window.addEventListener('pagehide', saveDraft);

  // Resume an unfinished onboarding at the step where it stopped.
  const draft = account?.draft;
  const resumeAt = draft?.step ? STEPS.findIndex((step) => step.id === draft.step) : -1;
  if (resumeAt > 0 && draft.answers && typeof draft.answers === 'object') {
    restore(draft.answers);
    idx = resumeAt;
    render();
    toast('Welcome back! Picking up where you left off 🌱');
  } else if (stepId() === 'result') {
    onResults();
  }
}
