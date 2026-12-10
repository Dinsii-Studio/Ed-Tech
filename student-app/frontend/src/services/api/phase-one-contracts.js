export class RequestValidationError extends TypeError {
  constructor(field, message) {
    super(message);
    this.name = 'RequestValidationError';
    this.code = 'INVALID_FIELD';
    this.field = field;
  }
}

function requireRecord(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RequestValidationError(label, `${label} must be an object.`);
  }
  return value;
}

function requireText(value, field, { min = 1, max = 120 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new RequestValidationError(field, `${field} must be between ${min} and ${max} characters.`);
  }
  return value.trim();
}

function requirePhone(value, field = 'identifier') {
  const phone = requireText(value, field, { min: 10, max: 10 });
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw new RequestValidationError(field, `${field} must be a valid 10-digit mobile number.`);
  }
  return phone;
}

function requireEmail(value, field = 'email') {
  const email = requireText(value, field, { min: 3, max: 254 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestValidationError(field, `${field} must be a valid email address.`);
  }
  return email.toLowerCase();
}

function requireSignupPassword(value) {
  const password = requireText(value, 'password', { min: 8, max: 128 });
  if (!/\d/.test(password)) {
    throw new RequestValidationError('password', 'password must contain at least one number.');
  }
  return password;
}

function requireRole(value, allowed = ['student', 'parent']) {
  if (!allowed.includes(value)) {
    throw new RequestValidationError('role', 'role must be student or parent.');
  }
  return value;
}

export function validateOtpRequest(input) {
  const value = requireRecord(input, 'request');
  const role = requireRole(value.role);
  if (!['signup', 'login', 'password-reset'].includes(value.purpose)) {
    throw new RequestValidationError('purpose', 'purpose is not supported.');
  }
  const identifier = value.purpose === 'password-reset' && role === 'parent'
    && typeof value.identifier === 'string'
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.identifier.trim())
    ? requireEmail(value.identifier, 'identifier')
    : requirePhone(value.identifier);
  return {
    role,
    purpose: value.purpose,
    identifier,
  };
}

export function validateOtpVerification(input) {
  const value = requireRecord(input, 'request');
  const code = requireText(value.code, 'code', { min: 4, max: 4 });
  if (!/^\d{4}$/.test(code)) {
    throw new RequestValidationError('code', 'code must contain exactly four digits.');
  }
  return {
    challengeId: requireText(value.challengeId, 'challengeId', { max: 80 }),
    code,
  };
}

export function validateSignup(input) {
  const value = requireRecord(input, 'request');
  const role = requireRole(value.role);
  const result = {
    role,
    challengeId: requireText(value.challengeId, 'challengeId', { max: 80 }),
    name: requireText(value.name, 'name', { min: 2, max: 80 }),
    phone: requirePhone(value.phone, 'phone'),
  };

  if (role === 'parent') {
    result.email = requireEmail(value.email);
    result.password = requireSignupPassword(value.password);
    result.relationship = requireText(value.relationship, 'relationship', { max: 40 });
  }

  return result;
}

export function validatePasswordLogin(input) {
  const value = requireRecord(input, 'request');
  const identifier = requireText(value.identifier, 'identifier', { min: 3, max: 254 });
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const isPhone = /^[6-9]\d{9}$/.test(identifier);
  if (!isEmail && !isPhone) {
    throw new RequestValidationError('identifier', 'identifier must be an email or 10-digit mobile number.');
  }
  return {
    role: 'parent',
    identifier: isEmail ? identifier.toLowerCase() : identifier,
    password: requireText(value.password, 'password', { min: 8, max: 128 }),
  };
}

export function validateStudentOnboarding(input) {
  const value = requireRecord(input, 'request');
  const classLevel = Number(value.classLevel);
  if (!Number.isInteger(classLevel) || classLevel < 5 || classLevel > 10) {
    throw new RequestValidationError('classLevel', 'classLevel must be between 5 and 10.');
  }
  if (!Array.isArray(value.interests) || value.interests.length < 1 || value.interests.length > 10) {
    throw new RequestValidationError('interests', 'Provide between 1 and 10 interests.');
  }

  return {
    name: requireText(value.name, 'name', { min: 2, max: 80 }),
    classLevel,
    educationBoard: requireText(value.educationBoard, 'educationBoard', { max: 80 }),
    medium: requireText(value.medium, 'medium', { max: 80 }),
    preferredLanguage: requireText(value.preferredLanguage, 'preferredLanguage', { max: 80 }),
    interests: value.interests.map((interest, index) => (
      requireText(interest, `interests[${index}]`, { max: 60 })
    )),
  };
}

export function validateStudentLinkCodeRequest(input) {
  const value = requireRecord(input, 'request');
  if (Object.keys(value).length > 0) {
    throw new RequestValidationError('request', 'No fields are accepted for student link-code issuance.');
  }
  return {};
}

export function validateParentChildLink(input) {
  const value = requireRecord(input, 'request');
  return {
    linkCode: requireText(value.linkCode, 'linkCode', { max: 128 }),
    relationship: requireText(value.relationship, 'relationship', { max: 40 }),
  };
}

export function validateSecondParentInvitation(input) {
  const value = requireRecord(input, 'request');
  const identifier = requireText(value.identifier, 'identifier', { min: 3, max: 254 });
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const normalizedIdentifier = isEmail
    ? requireEmail(identifier, 'identifier')
    : requirePhone(identifier, 'identifier');
  return {
    linkRequestId: requireText(value.linkRequestId, 'linkRequestId', { max: 80 }),
    identifier: normalizedIdentifier,
  };
}

export function validateParentalConsent(input) {
  const value = requireRecord(input, 'request');
  if (value.accepted !== true) {
    throw new RequestValidationError('accepted', 'Parental consent must be explicitly accepted.');
  }
  return {
    linkRequestId: requireText(value.linkRequestId, 'linkRequestId', { max: 80 }),
    accepted: true,
  };
}
