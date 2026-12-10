import { HttpError } from './errors.js';

export function requireAuthenticatedActor(actor) {
  if (
    actor === null
    || typeof actor !== 'object'
    || typeof actor.userId !== 'string'
    || actor.userId.trim() === ''
  ) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  return actor;
}

export function requireRole(actor, allowedRoles) {
  const authenticatedActor = requireAuthenticatedActor(actor);
  if (
    !Array.isArray(allowedRoles)
    || allowedRoles.length === 0
    || typeof authenticatedActor.role !== 'string'
    || !allowedRoles.includes(authenticatedActor.role)
  ) {
    throw new HttpError(403, 'FORBIDDEN', 'This action is not allowed.');
  }

  return authenticatedActor;
}
