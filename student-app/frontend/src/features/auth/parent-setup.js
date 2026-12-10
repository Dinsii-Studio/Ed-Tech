import { phaseOneApi } from '../../services/api/phase-one.js';
import { mockSession } from '../../services/auth/mock-session.js';

// Parent setup (child linking + consent) belongs to a verified parent only.
const session = mockSession.get();
if (session?.role !== 'parent') {
  window.location.replace(session?.role === 'student'
    ? '../../../index.html#/student/today'
    : './login-ui.html#login');
}

const linkForm = document.querySelector('#child-link-form');
const consentPanel = document.querySelector('#consent-panel');
const consentForm = document.querySelector('#consent-form');
const secondParentPanel = document.querySelector('#second-parent-panel');
const secondParentForm = document.querySelector('#second-parent-form');
const error = document.querySelector('#parent-error');
const success = document.querySelector('#parent-success');
let linkRequestId = null;

async function submitWithLoading(form, operation) {
  const button = form.querySelector('button[type="submit"]');
  error.hidden = true;
  error.textContent = '';
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    await operation();
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'The request could not be completed.';
    error.hidden = false;
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

linkForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitWithLoading(linkForm, async () => {
    const formData = new FormData(linkForm);
    const result = await phaseOneApi.requestParentChildLink({
      linkCode: formData.get('linkCode'),
      relationship: formData.get('relationship'),
    });
    linkRequestId = result.linkRequestId;
    linkForm.hidden = true;
    consentPanel.hidden = false;
  });
});

consentForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitWithLoading(consentForm, async () => {
    if (!document.querySelector('#consent-accepted').checked) {
      throw new Error('Confirm the parent or guardian consent to continue.');
    }
    if (!linkRequestId) {
      throw new Error('The link request has expired. Enter the child code again.');
    }
    await phaseOneApi.recordParentalConsent({ linkRequestId, accepted: true });
    // Consent is the last required first-time step; the second parent is optional.
    mockSession.completeSetup('parent');
    consentPanel.hidden = true;
    secondParentPanel.hidden = false;
  });
});

secondParentForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitWithLoading(secondParentForm, async () => {
    if (!linkRequestId) {
      throw new Error('Complete child linking and consent before inviting another parent.');
    }
    const formData = new FormData(secondParentForm);
    await phaseOneApi.inviteSecondParent({
      linkRequestId,
      identifier: formData.get('identifier'),
    });
    linkRequestId = null;
    secondParentPanel.hidden = true;
    document.querySelector('#parent-success-message').textContent =
      'A mock invitation was prepared. No email or SMS was sent, and no data was saved.';
    success.hidden = false;
  });
});

document.querySelector('#skip-second-parent').addEventListener('click', () => {
  linkRequestId = null;
  secondParentPanel.hidden = true;
  document.querySelector('#parent-success-message').textContent =
    'This was a mock flow. Parent-child linking and consent were not saved.';
  success.hidden = false;
});

// Mock-only convenience so the linking step can be demonstrated without
// first completing a student signup in this same tab.
document.querySelector('#demo-link-code').addEventListener('click', async (event) => {
  const trigger = event.currentTarget;
  trigger.disabled = true;
  try {
    const { linkCode } = await phaseOneApi.createStudentLinkCode();
    const input = document.querySelector('#link-code');
    input.value = linkCode;
    input.focus();
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'Could not create a demo code.';
    error.hidden = false;
  } finally {
    trigger.disabled = false;
  }
});
