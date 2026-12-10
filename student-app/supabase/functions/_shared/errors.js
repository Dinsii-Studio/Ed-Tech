export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorResponse(error) {
  const known = error instanceof HttpError;
  if (!known) {
    console.error('Unhandled Edge Function error:', error);
  }

  const status = known ? error.status : 500;
  const code = known ? error.code : 'INTERNAL_ERROR';
  const message = known ? error.message : 'An unexpected error occurred.';
  const body = {
    error: {
      code,
      message,
      ...(known && error.details !== undefined ? { details: error.details } : {}),
    },
  };

  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
