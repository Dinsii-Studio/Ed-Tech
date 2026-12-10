const DEFAULT_CONFIG = Object.freeze({
  apiMode: 'mock',
  apiBaseUrl: '',
});

export function getRuntimeConfig(source = globalThis.DINSII_CONFIG) {
  if (source === undefined) {
    return DEFAULT_CONFIG;
  }

  if (source === null || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('DINSII_CONFIG must be an object.');
  }
  if (Object.keys(source).some((key) => !['apiMode', 'apiBaseUrl'].includes(key))) {
    throw new TypeError('DINSII_CONFIG may contain only apiMode and apiBaseUrl.');
  }

  const apiMode = source.apiMode ?? DEFAULT_CONFIG.apiMode;
  const apiBaseUrl = source.apiBaseUrl ?? DEFAULT_CONFIG.apiBaseUrl;

  if (apiMode !== 'mock' && apiMode !== 'http') {
    throw new TypeError('DINSII_CONFIG.apiMode must be "mock" or "http".');
  }
  if (typeof apiBaseUrl !== 'string') {
    throw new TypeError('DINSII_CONFIG.apiBaseUrl must be a string.');
  }
  if (apiMode === 'http' && apiBaseUrl.trim() === '') {
    throw new TypeError('DINSII_CONFIG.apiBaseUrl is required in http mode.');
  }
  if (apiBaseUrl !== '') {
    const parsedUrl = new URL(apiBaseUrl);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new TypeError('DINSII_CONFIG.apiBaseUrl must use HTTP or HTTPS.');
    }
    if (
      parsedUrl.protocol === 'http:'
      && !['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname)
    ) {
      throw new TypeError('DINSII_CONFIG.apiBaseUrl must use HTTPS outside localhost.');
    }
    if (parsedUrl.username || parsedUrl.password) {
      throw new TypeError('DINSII_CONFIG.apiBaseUrl must not contain credentials.');
    }
  }

  return Object.freeze({ apiMode, apiBaseUrl });
}
