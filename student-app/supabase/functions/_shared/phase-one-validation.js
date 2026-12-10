import { HttpError } from './errors.js';

function record(value, field = 'request') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', `${field} must be a JSON object.`, { field });
  }
  return value;
}

function text(value, field, { min = 1, max = 120 } = {}) {
  if (
    typeof value !== 'string'
    || value.trim().length < min
    || value.trim().length > max
  ) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be between ${min} and ${max} characters.`, { field });
  }
  return value.trim();
}

function phone(value, field = 'identifier') {
  const result = text(value, field, { min: 10, max: 10 });
  if (!/^[6-9]\d{9}$/.test(result)) {
    throw new HttpError(400, 'INVALID_FIELD', `${field} must be a valid 10-digit mobile number.`, { field });
  }
  return result;
}

function role(value) {
  if (!['student', 'parent'].includes(value)) {
    throw new HttpError(400, 'INVALID_FIELD', 'role must be student or parent.', { field: 'role' });
  }
  return value;
}

function email(value) {
  const result = text(value, 'email', { min: 3, max: 254 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) {
    throw new HttpError(400, 'INVALID_FIELD', 'email must be valid.', { field: 'email' });
  }
  return result.toLowerCase();
}

function signupPassword(value) {
  const result = text(value, 'password', { min: 8, max: 128 });
  if (!/\d/.test(result)) {
    throw new HttpError(400, 'INVALID_FIELD', 'password must contain at least one number.', { field: 'password' });
  }
  return result;
}

export function validateOtpRequest(input) {
  const value = record(input);
  if (!['signup', 'login', 'password-reset'].includes(value.purpose)) {
    throw new HttpError(400, 'INVALID_FIELD', 'purpose is not supported.', { field: 'purpose' });
  }
  const userRole = role(value.role);
  const identifier = value.purpose === 'password-reset' && userRole === 'parent'
    && typeof value.identifier === 'string'
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.identifier.trim())
    ? email(value.identifier)
    : phone(value.identifier);
  return {
    role: userRole,
    purpose: value.purpose,
    identifier,
  };
}

export function validateOtpVerification(input) {
  const value = record(input);
  const code = text(value.code, 'code', { min: 4, max: 4 });
  if (!/^\d{4}$/.test(code)) {
    throw new HttpError(400, 'INVALID_FIELD', 'code must contain exactly four digits.', { field: 'code' });
  }
  return {
    challengeId: text(value.challengeId, 'challengeId', { max: 80 }),
    code,
  };
}

export function validateSignup(input) {
  const value = record(input);
  const result = {
    role: role(value.role),
    challengeId: text(value.challengeId, 'challengeId', { max: 80 }),
    name: text(value.name, 'name', { min: 2, max: 80 }),
    phone: phone(value.phone, 'phone'),
  };
  if (result.role === 'parent') {
    result.email = email(value.email);
    result.password = signupPassword(value.password);
    result.relationship = text(value.relationship, 'relationship', { max: 40 });
  }
  return result;
}

export function validatePasswordLogin(input) {
  const value = record(input);
  const identifier = text(value.identifier, 'identifier', { min: 3, max: 254 });
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const isPhone = /^[6-9]\d{9}$/.test(identifier);
  if (!isEmail && !isPhone) {
    throw new HttpError(400, 'INVALID_FIELD', 'identifier must be an email or 10-digit mobile number.', { field: 'identifier' });
  }
  return {
    role: 'parent',
    identifier: isEmail ? identifier.toLowerCase() : identifier,
    password: text(value.password, 'password', { min: 8, max: 128 }),
  };
}

export function validateStudentOnboarding(input) {
  const value = record(input);
  const classLevel = Number(value.classLevel);
  if (!Number.isInteger(classLevel) || classLevel < 5 || classLevel > 10) {
    throw new HttpError(400, 'INVALID_FIELD', 'classLevel must be between 5 and 10.', { field: 'classLevel' });
  }
  if (!Array.isArray(value.interests) || value.interests.length < 1 || value.interests.length > 10) {
    throw new HttpError(400, 'INVALID_FIELD', 'Provide between 1 and 10 interests.', { field: 'interests' });
  }
  return {
    name: text(value.name, 'name', { min: 2, max: 80 }),
    classLevel,
    educationBoard: text(value.educationBoard, 'educationBoard', { max: 80 }),
    medium: text(value.medium, 'medium', { max: 80 }),
    preferredLanguage: text(value.preferredLanguage, 'preferredLanguage', { max: 80 }),
    interests: value.interests.map((value, index) => text(value, `interests[${index}]`, { max: 60 })),
  };
}

export function validateStudentLinkCodeRequest(input) {
  const value = record(input);
  if (Object.keys(value).length > 0) {
    throw new HttpError(400, 'INVALID_FIELD', 'No fields are accepted for student link-code issuance.', { field: 'request' });
  }
  return {};
}

export function validateParentChildLink(input) {
  const value = record(input);
  return {
    linkCode: text(value.linkCode, 'linkCode', { max: 128 }),
    relationship: text(value.relationship, 'relationship', { max: 40 }),
  };
}

export function validateSecondParentInvitation(input) {
  const value = record(input);
  const identifier = text(value.identifier, 'identifier', { min: 3, max: 254 });
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  return {
    linkRequestId: text(value.linkRequestId, 'linkRequestId', { max: 80 }),
    identifier: isEmail ? email(identifier) : phone(identifier, 'identifier'),
  };
}

export function validateParentalConsent(input) {
  const value = record(input);
  if (value.accepted !== true) {
    throw new HttpError(400, 'INVALID_FIELD', 'Parental consent must be explicitly accepted.', { field: 'accepted' });
  }
  return {
    linkRequestId: text(value.linkRequestId, 'linkRequestId', { max: 80 }),
    accepted: true,
  };
}

export function contractPending(operation) {
  return new HttpError(
    501,
    'API_CONTRACT_PENDING',
    `${operation} is unavailable until the database owner approves the API contract.`,
  );
}
