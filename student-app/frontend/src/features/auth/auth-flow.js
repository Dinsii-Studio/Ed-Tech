import { phaseOneApi } from '../../services/api/phase-one.js';
import { authDestinations, mockSession } from '../../services/auth/mock-session.js';
import { verifyOtpAndResolveDestination } from './otp-verification.js';

let pendingFlow = null;
const feedback = document.createElement('p');
feedback.id = 'auth-feedback';
feedback.className = 'hint c';
feedback.setAttribute('role', 'alert');
feedback.hidden = true;
document.querySelector('.card').append(feedback);

const screenOrder = ['role', 'child', 'student-login', 'login', 'reg', 'otp', 'forgot', 'done'];
let currentScreen = screenOrder.includes(window.location.hash.slice(1))
  ? window.location.hash.slice(1)
  : 'role';
const screenHistory = [currentScreen];

function renderScreen(id) {
  for (const screen of document.querySelectorAll('.scr')) {
    screen.classList.toggle('on', screen.id === id);
    screen.classList.remove('L');
  }
  currentScreen = id;
  document.querySelector('#back').style.visibility = ['role', 'done'].includes(id) ? 'hidden' : 'visible';
  document.querySelector('#tabs').style.display = ['login', 'reg'].includes(id) ? '' : 'none';
  document.querySelector('#tabs').classList.toggle('r', id === 'reg');
  for (const tab of document.querySelectorAll('#tabs button')) {
    tab.classList.toggle('on', tab.dataset.go === id);
  }

  const isStudent = id === 'child' || id === 'student-login'
    || (id === 'otp' && pendingFlow?.role === 'student');
  document.querySelector('#logo').innerHTML = `Sprout <b>·</b> ${id === 'role'
    ? 'Welcome'
    : isStudent ? 'Student Portal' : 'Parent Portal'}`;
  document.querySelector('#mas').dataset.s = id;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function navigateScreen(id, { replace = false } = {}) {
  if (!screenOrder.includes(id)) return;
  if (!replace && id !== currentScreen) screenHistory.push(id);
  if (replace) screenHistory[screenHistory.length - 1] = id;
  const method = replace ? 'replaceState' : 'pushState';
  window.history[method]({ screen: id }, '', `#${id}`);
  renderScreen(id);
}

function goBack() {
  if (screenHistory.length > 1) {
    screenHistory.pop();
    const previous = screenHistory[screenHistory.length - 1];
    window.history.replaceState({ screen: previous }, '', `#${previous}`);
    renderScreen(previous);
  } else {
    navigateScreen('role', { replace: true });
  }
}

document.addEventListener('popstate', () => {
  const screen = window.location.hash.slice(1);
  if (screenOrder.includes(screen)) {
    currentScreen = screen;
    screenHistory.splice(0, screenHistory.length, screen);
    renderScreen(screen);
  }
});

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const roleButton = target.closest('.row[data-role]');
  if (roleButton) {
    event.preventDefault();
    event.stopImmediatePropagation();
    navigateScreen(roleButton.dataset.role === 'child' ? 'child' : 'login');
    return;
  }

  const navigation = target.closest('[data-go]');
  if (navigation) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const destination = navigation.dataset.go;
    if (destination === 'back') goBack();
    else navigateScreen(destination);
    return;
  }

  const modeButton = target.closest('#lm button[data-m]');
  if (modeButton) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const useOtp = modeButton.dataset.m === 'otp';
    for (const button of document.querySelectorAll('#lm button')) {
      button.classList.toggle('on', button === modeButton);
    }
    document.querySelector('#lmob').style.display = useOtp ? '' : 'none';
    document.querySelector('#lpw').style.display = useOtp ? 'none' : '';
    document.querySelector('#lgo').firstChild.textContent = useOtp ? 'Get login OTP →' : 'Log in →';
    return;
  }

  const relationButton = target.closest('#rel button');
  if (relationButton) {
    event.preventDefault();
    event.stopImmediatePropagation();
    for (const button of document.querySelectorAll('#rel button')) {
      button.classList.toggle('on', button === relationButton);
    }
    document.querySelector('#rel-other-wrap').hidden = relationButton.textContent.trim() !== 'Other';
    return;
  }

  const toggle = target.closest('#agree, #wa');
  if (toggle) {
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle.classList.toggle('on');
    return;
  }

  const eye = target.closest('.eye');
  if (eye) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const input = eye.previousElementSibling;
    input.type = input.type === 'password' ? 'text' : 'password';
    input.focus();
  }
}, true);

document.querySelector('#back').onclick = goBack;
renderScreen(currentScreen);
for (const input of document.querySelectorAll('#lph, #rp, #cph, #slph')) {
  input.addEventListener('input', () => {
    const value = digits(input.value).slice(0, 10);
    input.value = value.length > 5 ? `${value.slice(0, 5)} ${value.slice(5)}` : value;
  });
}

for (const [index, input] of [...document.querySelectorAll('#boxes input')].entries()) {
  input.addEventListener('input', () => {
    input.value = digits(input.value).slice(-1);
    input.classList.toggle('f1', input.value !== '');
    if (input.value) document.querySelectorAll('#boxes input')[index + 1]?.focus();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Backspace' && !input.value) {
      document.querySelectorAll('#boxes input')[index - 1]?.focus();
    }
  });
}

document.querySelector('#boxes').addEventListener('paste', (event) => {
  const code = digits(event.clipboardData.getData('text')).slice(0, 4);
  if (!code) return;
  event.preventDefault();
  const inputs = document.querySelectorAll('#boxes input');
  [...code].forEach((digit, index) => {
    inputs[index].value = digit;
    inputs[index].classList.add('f1');
  });
  inputs[Math.min(code.length, 3)].focus();
});

for (const button of document.querySelectorAll('#rsms, #rwa')) {
  button.onclick = function resendOtp() {
    if (!pendingFlow) return;
    void requestOtp(this, {
      role: pendingFlow.role,
      purpose: pendingFlow.purpose,
      identifier: pendingFlow.identifier,
      signup: pendingFlow.signup,
    });
  };
}

function showFeedback(message) {
  feedback.textContent = message;
  feedback.hidden = false;
}

function clearFeedback() {
  feedback.textContent = '';
  feedback.hidden = true;
}

function digits(value) {
  return value.replace(/\D/g, '');
}

function setFieldValidity(input, valid) {
  const wrapper = input.closest('.in');
  wrapper?.classList.toggle('bad', !valid);
  wrapper?.classList.toggle('good', valid);
  return valid;
}

function validPhone(input) {
  return setFieldValidity(input, /^[6-9]\d{9}$/.test(digits(input.value)));
}

function validateParentIdentifier(input) {
  const value = input.value.trim();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    || /^[6-9]\d{9}$/.test(digits(value));
  return setFieldValidity(input, valid);
}

async function withLoading(button, action) {
  if (button.disabled) return;
  clearFeedback();
  button.disabled = true;
  button.classList.add('load');
  button.setAttribute('aria-busy', 'true');
  try {
    await action();
  } catch (error) {
    showFeedback(error instanceof Error ? error.message : 'The request could not be completed.');
  } finally {
    button.disabled = false;
    button.classList.remove('load');
    button.removeAttribute('aria-busy');
  }
}

function navigate(relativeUrl) {
  window.location.assign(new URL(relativeUrl, window.location.href));
}

function startOtpScreen(identifier) {
  document.querySelector('#shown').textContent = identifier.includes('@')
    ? identifier
    : `+91 ${digits(identifier)}`;
  for (const input of document.querySelectorAll('#boxes input')) {
    input.value = '';
    input.classList.remove('f1');
  }
  navigateScreen('otp');
  document.querySelector('#boxes input').focus();
  let seconds = 30;
  const resendButtons = document.querySelectorAll('#rsms, #rwa');
  for (const button of resendButtons) button.disabled = true;
  const timer = document.querySelector('#timer');
  timer.textContent = `Resend in ${seconds}s`;
  clearInterval(startOtpScreen.interval);
  startOtpScreen.interval = setInterval(() => {
    seconds -= 1;
    timer.textContent = seconds > 0 ? `Resend in ${seconds}s` : 'Didn’t get it? Resend now';
    if (seconds <= 0) {
      clearInterval(startOtpScreen.interval);
      for (const button of resendButtons) button.disabled = false;
    }
  }, 1000);
}

async function requestOtp(button, { role, purpose, identifier, signup }) {
  await withLoading(button, async () => {
    const result = await phaseOneApi.requestOtp({ role, purpose, identifier });
    pendingFlow = {
      role,
      purpose,
      identifier: identifier.includes('@') ? identifier.trim().toLowerCase() : digits(identifier),
      challengeId: result.challengeId,
      signup,
    };
    startOtpScreen(identifier);
  });
}

const childPhone = document.querySelector('#cph');
document.querySelector('#cgo').onclick = function onStudentSignup() {
  const nameInput = document.querySelector('#cn');
  const name = nameInput.value.trim();
  const validName = setFieldValidity(nameInput, name.length >= 2 && name.length <= 80);
  if (!validName || !validPhone(childPhone)) {
    showFeedback('Enter a name and a valid mobile number to continue.');
    return;
  }
  void requestOtp(this, {
    role: 'student',
    purpose: 'signup',
    identifier: digits(childPhone.value),
    signup: { name, phone: digits(childPhone.value) },
  });
};

const studentLoginPhone = document.querySelector('#slph');
document.querySelector('#slgo').onclick = function onStudentLogin() {
  if (!validPhone(studentLoginPhone)) {
    showFeedback('Enter a valid 10-digit mobile number.');
    return;
  }
  void requestOtp(this, {
    role: 'student',
    purpose: 'login',
    identifier: digits(studentLoginPhone.value),
  });
};

const parentLoginPhone = document.querySelector('#lph');
document.querySelector('#lgo').onclick = function onParentLogin() {
  if (document.querySelector('#lm button.on')?.dataset.m === 'otp') {
    if (!validPhone(parentLoginPhone)) {
      showFeedback('Enter a valid 10-digit mobile number.');
      return;
    }
    void requestOtp(this, {
      role: 'parent',
      purpose: 'login',
      identifier: digits(parentLoginPhone.value),
    });
    return;
  }

  const identifierInput = document.querySelector('#lid');
  const passwordInput = document.querySelector('#lpass');
  const validIdentifier = validateParentIdentifier(identifierInput);
  const validPassword = setFieldValidity(passwordInput, passwordInput.value.length >= 8);
  if (!validIdentifier || !validPassword) {
    showFeedback('Enter a valid email or mobile number and a password of at least 8 characters.');
    return;
  }

  void withLoading(this, async () => {
    await phaseOneApi.passwordLogin({
      identifier: identifierInput.value.includes('@')
        ? identifierInput.value.trim()
        : digits(identifierInput.value),
      password: passwordInput.value,
    });
    passwordInput.value = '';
    // Existing parent account (mock): open the parent dashboard directly.
    mockSession.start({ role: 'parent', purpose: 'login' });
    navigate(authDestinations.parentHome);
  });
};

document.querySelector('#rgo').onclick = function onParentSignup() {
  const nameInput = document.querySelector('#rn');
  const emailInput = document.querySelector('#re');
  const phoneInput = document.querySelector('#rp');
  const passwordInput = document.querySelector('#rpw');
  const relationship = document.querySelector('#rel button.on')?.textContent.trim() ?? '';
  const otherRelationship = document.querySelector('#rel-other').value.trim();
  const name = nameInput.value.trim();
  const email = emailInput.value.trim();
  const phone = digits(phoneInput.value);
  const password = passwordInput.value;

  const validName = setFieldValidity(nameInput, name.length >= 2 && name.length <= 80);
  const validEmail = setFieldValidity(emailInput, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  const validPhoneNumber = validPhone(phoneInput);
  const validPassword = setFieldValidity(passwordInput, password.length >= 8 && /\d/.test(password));
  const validRelationship = relationship !== 'Other' || otherRelationship.length >= 2;
  if (!validName || !validEmail || !validPhoneNumber || !validPassword || !validRelationship) {
    showFeedback('Check your name, email, mobile, password, and relationship details.');
    return;
  }
  if (!document.querySelector('#agree').classList.contains('on')) {
    showFeedback('Accept the parent account terms to continue.');
    return;
  }

  void requestOtp(this, {
    role: 'parent',
    purpose: 'signup',
    identifier: phone,
    signup: {
      name,
      email,
      phone,
      password,
      relationship: relationship === 'Other' ? otherRelationship : relationship,
    },
  });
};

function flagOtpError() {
  const boxes = document.querySelector('#boxes');
  boxes.classList.remove('bad');
  void boxes.offsetWidth;
  boxes.classList.add('bad');
  boxes.setAttribute('aria-invalid', 'true');
}

function clearOtpError() {
  const boxes = document.querySelector('#boxes');
  boxes.classList.remove('bad');
  boxes.removeAttribute('aria-invalid');
}

document.querySelector('#boxes').addEventListener('input', () => {
  clearOtpError();
  if (!feedback.hidden) clearFeedback();
});

let verifying = false;
document.querySelector('#vgo').onclick = async function onVerifyOtp() {
  // Guard against double taps and Enter repeats while a request is in flight.
  if (verifying) return;
  const button = this;
  const code = [...document.querySelectorAll('#boxes input')].map((input) => input.value).join('');
  verifying = true;
  clearFeedback();
  button.disabled = true;
  button.classList.add('load');
  button.setAttribute('aria-busy', 'true');
  let destination = null;
  try {
    destination = await verifyOtpAndResolveDestination({
      api: phaseOneApi,
      session: mockSession,
      flow: pendingFlow,
      code,
    });
  } catch (error) {
    flagOtpError();
    showFeedback(error instanceof Error ? error.message : 'The code could not be verified.');
    const inputs = document.querySelectorAll('#boxes input');
    inputs[inputs.length - 1].focus();
    inputs[inputs.length - 1].select();
  }

  if (destination) {
    // Keep the button locked; the page is about to change.
    pendingFlow = null;
    clearInterval(startOtpScreen.interval);
    navigate(destination);
    return;
  }
  verifying = false;
  button.disabled = false;
  button.classList.remove('load');
  button.removeAttribute('aria-busy');
};

for (const input of document.querySelectorAll('#boxes input')) {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') document.querySelector('#vgo').click();
  });
}

document.querySelector('#fgo').onclick = function onPasswordReset() {
  const identifierInput = document.querySelector('#fid');
  if (!validateParentIdentifier(identifierInput)) {
    showFeedback('Enter a valid mobile number or email.');
    return;
  }
  void requestOtp(this, {
    role: 'parent',
    purpose: 'password-reset',
    identifier: identifierInput.value.includes('@')
      ? identifierInput.value.trim()
      : digits(identifierInput.value),
  });
};

document.querySelector('#dgo').onclick = () => navigate('./login-ui.html#role');
document.querySelector('#lo').onclick = () => {
  mockSession.clear();
  navigate('./login-ui.html#role');
};

