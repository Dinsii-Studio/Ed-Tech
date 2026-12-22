/**
 * Safe video handling for English lessons (API-01 v2 Video:
 * { provider: 'youtube' | 'vimeo', external_id: string, duration_s: int | null }).
 *
 * Pure functions only: this module never creates an iframe, never loads a
 * player script and never contacts a provider. It decides whether a lesson
 * video may be embedded and, if so, builds the embed URL from a validated ID
 * on an approved origin. Everything else is "unavailable" with a reason.
 * The iframe itself is built by english-learn-page.js, only after the student
 * presses Play, with VIDEO_FRAME_POLICY.
 */

/** Same rule as the database constraint on video external IDs. */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Per-provider ID formats, the same as the server's learner projection
 * (backend/app/domain/curriculum/media.py PATTERNS): an 11-character YouTube
 * ID, or a numeric Vimeo ID. Format only: no availability or rights check.
 */
export const PROVIDER_ID_PATTERNS = Object.freeze({
  youtube: /^[A-Za-z0-9_-]{11}$/,
  vimeo: /^[1-9][0-9]{0,63}$/,
});

/**
 * IDs the server reserves as placeholders or synthetic stubs
 * (media.py RESERVED, compared case-insensitively). The server never projects
 * them; one that still arrives is never sent to a provider. The client-test
 * fixture stub is also reserved there; PLACEHOLDER_ID_PATTERN already blocks it,
 * so it is not named in shipped code.
 */
const RESERVED_IDS = new Set([
  'REPLACE_ME',
  'SYNVIDEO0001',
  'SYNTHETIC-V1',
  'REPLACE_ME_2',
  'ABCDEF_123',
  'ABC123',
  'ABC',
]);

/** The only origins an English lesson video may be embedded from. */
export const VIDEO_EMBED_ORIGINS = Object.freeze({
  youtube: 'https://www.youtube-nocookie.com',
  vimeo: 'https://player.vimeo.com',
});

const EMBED_PATHS = Object.freeze({
  youtube: '/embed/',
  vimeo: '/video/',
});

/** Privacy-preserving player options: no related videos, no tracking. */
const EMBED_QUERY = Object.freeze({
  youtube: 'rel=0',
  vimeo: 'dnt=1',
});

/**
 * Placeholder-style IDs, such as the synthetic stub in the API-01 client
 * fixtures. API-01 exposes only usable, non-placeholder IDs, so one that still
 * arrives is a stub: it must never be sent to a provider or counted as playback
 * evidence. Real YouTube IDs are random and Vimeo IDs are numeric, so a false
 * match is practically impossible, and it fails safe (video unavailable).
 * The fixture ID itself is deliberately not named in shipped code.
 */
const PLACEHOLDER_ID_PATTERN = /^(demo|test|sample|placeholder|fake|stub|example)_/i;

/**
 * Attributes the iframe renderer must use with an available video.
 * - sandbox: the player needs scripts and its own origin, and nothing more. No
 *   popups, top navigation, forms or downloads, so a child cannot be taken off
 *   the lesson from inside the player.
 * - allow: no autoplay, camera, microphone, geolocation or other features.
 * - referrerPolicy: providers need the page origin, never the full URL.
 */
export const VIDEO_FRAME_POLICY = Object.freeze({
  sandbox: 'allow-scripts allow-same-origin allow-presentation',
  allow: 'encrypted-media; picture-in-picture; fullscreen',
  referrerPolicy: 'strict-origin-when-cross-origin',
});

export const VIDEO_UNAVAILABLE_REASON = Object.freeze({
  MISSING: 'missing',
  UNSUPPORTED_PROVIDER: 'unsupported_provider',
  INVALID_ID: 'invalid_id',
  BLOCKED_ID: 'blocked_id',
});

const UNAVAILABLE_MESSAGE = 'The video for this lesson is not available right now.';

function unavailable(reason) {
  return Object.freeze({ status: 'unavailable', reason, message: UNAVAILABLE_MESSAGE });
}

export function isSupportedProvider(provider) {
  return typeof provider === 'string' && Object.hasOwn(VIDEO_EMBED_ORIGINS, provider);
}

export function isValidVideoId(externalId) {
  return typeof externalId === 'string' && VIDEO_ID_PATTERN.test(externalId);
}

export function isBlockedVideoId(externalId) {
  return typeof externalId === 'string'
    && (PLACEHOLDER_ID_PATTERN.test(externalId) || RESERVED_IDS.has(externalId.toUpperCase()));
}

/** True when the ID has the provider's own format (see PROVIDER_ID_PATTERNS). */
export function matchesProviderFormat(provider, externalId) {
  return isSupportedProvider(provider)
    && typeof externalId === 'string'
    && PROVIDER_ID_PATTERNS[provider].test(externalId);
}

function isEmbeddable(provider, externalId) {
  return isValidVideoId(externalId)
    && !isBlockedVideoId(externalId)
    && matchesProviderFormat(provider, externalId);
}

/** "m:ss" for a whole number of seconds, or null when unknown or unusable. */
export function formatVideoDuration(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Builds the embed URL for a validated provider and ID, or returns null.
 * The ID is checked here as well, so no caller can build an unsafe URL.
 */
export function buildEmbedUrl(provider, externalId) {
  if (!isEmbeddable(provider, externalId)) return null;
  return `${VIDEO_EMBED_ORIGINS[provider]}${EMBED_PATHS[provider]}${externalId}?${EMBED_QUERY[provider]}`;
}

/** True only for an HTTPS URL on an approved origin with a valid video path. */
export function isApprovedEmbedUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    return false;
  }
  const provider = Object.keys(VIDEO_EMBED_ORIGINS)
    .find((name) => VIDEO_EMBED_ORIGINS[name] === parsed.origin);
  if (!provider) return false;
  const path = EMBED_PATHS[provider];
  if (!parsed.pathname.startsWith(path)) return false;
  const id = parsed.pathname.slice(path.length);
  return isEmbeddable(provider, id);
}

/**
 * The lesson's video as a UI state.
 * - { status: 'unavailable', reason, message } for null, unsupported or unsafe data.
 * - { status: 'available', provider, externalId, embedUrl, durationSeconds, durationLabel }.
 */
export function videoState(video) {
  if (video === null || video === undefined || typeof video !== 'object' || Array.isArray(video)) {
    return unavailable(VIDEO_UNAVAILABLE_REASON.MISSING);
  }
  if (!isSupportedProvider(video.provider)) {
    return unavailable(VIDEO_UNAVAILABLE_REASON.UNSUPPORTED_PROVIDER);
  }
  if (!isValidVideoId(video.external_id)) {
    return unavailable(VIDEO_UNAVAILABLE_REASON.INVALID_ID);
  }
  if (isBlockedVideoId(video.external_id)) {
    return unavailable(VIDEO_UNAVAILABLE_REASON.BLOCKED_ID);
  }
  if (!matchesProviderFormat(video.provider, video.external_id)) {
    return unavailable(VIDEO_UNAVAILABLE_REASON.INVALID_ID);
  }
  const durationLabel = formatVideoDuration(video.duration_s);
  return Object.freeze({
    status: 'available',
    provider: video.provider,
    externalId: video.external_id,
    embedUrl: buildEmbedUrl(video.provider, video.external_id),
    durationSeconds: durationLabel === null ? null : video.duration_s,
    durationLabel,
  });
}
