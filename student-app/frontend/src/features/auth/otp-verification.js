import { destinationAfterVerification } from '../../services/auth/mock-session.js';

/**
 * DOM-free OTP verification step shared by the student and parent flows.
 *
 * Resolves with the next page (relative to login-ui.html) on success and
 * rejects with a user-facing Error on failure, without touching the session,
 * so the caller can stay on the OTP screen and let the user retry.
 */
export async function verifyOtpAndResolveDestination({ api, session, flow, code }) {
  if (!flow) {
    throw new Error('This verification request expired. Go back and request a new code.');
  }
  if (!/^\d{4}$/.test(code)) {
    throw new Error('Enter all four digits of the verification code.');
  }

  const verified = await api.verifyOtp({ challengeId: flow.challengeId, code });
  if (!verified?.verified || verified.role !== flow.role) {
    throw new Error('Incorrect OTP. Please check the 4-digit code and try again.');
  }

  if (flow.purpose === 'signup') {
    await api.signup({ ...flow.signup, role: flow.role, challengeId: flow.challengeId });
  }

  // Password reset verifies identity only; it does not sign anyone in.
  if (flow.purpose === 'password-reset') return destinationAfterVerification(flow);
  const started = session.start({
    role: flow.role,
    purpose: flow.purpose,
    accountId: flow.identifier,
    name: flow.signup?.name,
  });
  return destinationAfterVerification(flow, started);
}
