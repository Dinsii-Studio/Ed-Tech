import { phaseOneApi } from '../../services/api/phase-one.js';
import { mockSession } from '../../services/auth/mock-session.js';

// Onboarding is only for a student who just verified a signup OTP.
const session = mockSession.get();
if (session?.role !== 'student') {
  window.location.replace(session?.role === 'parent'
    ? '../../../index.html#/parent/overview'
    : '../auth/login-ui.html#child');
}

const form = document.querySelector('#student-onboarding');
const error = document.querySelector('#onboarding-error');
const success = document.querySelector('#onboarding-success');
const submit = form.querySelector('button[type="submit"]');

const alternateFields = [
  ['#education-board', 'Other', '#other-board-field'],
  ['#student-medium', 'Other', '#other-medium-field'],
  ['#preferred-language', 'Other', '#other-language-field'],
];

for (const [select, value, field] of alternateFields) {
  const control = document.querySelector(select);
  const alternate = document.querySelector(field);
  control.addEventListener('change', () => {
    alternate.hidden = control.value !== value;
    if (control.value !== value) {
      alternate.querySelector('input').value = '';
    }
  });
}

function readForm() {
  const value = new FormData(form);
  const board = value.get('educationBoard');
  const medium = value.get('medium');
  const preferredLanguage = value.get('preferredLanguage');
  const interests = String(value.get('interests') ?? '')
    .split(/[,\n]/)
    .map((interest) => interest.trim())
    .filter(Boolean);

  return {
    name: value.get('name'),
    classLevel: value.get('classLevel'),
    educationBoard: board === 'Other' ? document.querySelector('#other-board').value : board,
    medium: medium === 'Other' ? document.querySelector('#other-medium').value : medium,
    preferredLanguage: preferredLanguage === 'Other'
      ? document.querySelector('#other-language').value
      : preferredLanguage,
    interests,
  };
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.hidden = true;
  error.textContent = '';
  submit.disabled = true;
  submit.setAttribute('aria-busy', 'true');

  try {
    await phaseOneApi.saveStudentOnboarding(readForm());
    const linkCode = await phaseOneApi.createStudentLinkCode();
    document.querySelector('#parent-link-code').textContent = linkCode.linkCode;
    mockSession.completeSetup('student');
    form.hidden = true;
    success.hidden = false;
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'Could not submit student setup.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
    submit.removeAttribute('aria-busy');
  }
});
