import { getRuntimeConfig } from '../../config/env.js';
import { mockAdapter } from './mock-adapter.js';

export class ApiError extends Error {
  constructor(message, { code = 'API_ERROR', status = 0, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function fetchAdapter(url, options) {
  return fetch(url, options);
}

export function createApiClient({
  baseUrl,
  adapter,
} = {}) {
  const config = getRuntimeConfig();
  baseUrl ??= config.apiBaseUrl;
  adapter ??= config.apiMode === 'mock' ? mockAdapter : fetchAdapter;

  if (typeof adapter !== 'function') {
    throw new TypeError('API adapter must be a function.');
  }

  const base = baseUrl || globalThis.location?.origin || 'http://localhost';

  async function request(path, { method = 'GET', body, signal } = {}) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
      throw new TypeError('API path must be an absolute path beginning with /.');
    }

    const headers = new Headers({ Accept: 'application/json' });
    const options = { method, headers, signal };
    if (body !== undefined) {
      headers.set('Content-Type', 'application/json');
      options.body = JSON.stringify(body);
    }

    const response = await adapter(new URL(path, base), options);
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new ApiError('API returned an invalid JSON response.', {
        code: 'INVALID_RESPONSE',
        status: response.status,
        details: error,
      });
    }

    if (!response.ok) {
      const error = payload?.error;
      throw new ApiError(error?.message ?? 'API request failed.', {
        code: error?.code ?? 'HTTP_ERROR',
        status: response.status,
        details: error?.details,
      });
    }

    if (payload === null || typeof payload !== 'object' || !('data' in payload)) {
      throw new ApiError('API response must use the { data } envelope.', {
        code: 'INVALID_RESPONSE',
        status: response.status,
      });
    }

    return payload.data;
  }

  return Object.freeze({
    get: (path, options = {}) => request(path, { ...options, method: 'GET' }),
    post: (path, body, options = {}) => request(path, { ...options, method: 'POST', body }),
  });
}
