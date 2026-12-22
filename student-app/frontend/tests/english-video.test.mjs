import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  VIDEO_EMBED_ORIGINS,
  VIDEO_FRAME_POLICY,
  VIDEO_ID_PATTERN,
  VIDEO_UNAVAILABLE_REASON,
  buildEmbedUrl,
  formatVideoDuration,
  isApprovedEmbedUrl,
  isBlockedVideoId,
  isSupportedProvider,
  isValidVideoId,
  videoState,
} from '../src/features/learn/english/english-video.js';

// Synthetic API-01 snapshots, loaded in tests only.
const fixtures = JSON.parse(readFileSync(
  new URL('../../../backend/docs/integration/english-read-fixtures.json', import.meta.url),
  'utf8',
));

// Synthetic IDs that only match the ID rule. No provider is ever contacted.
const YT_ID = 'aB3_x-9ZqLm';
const VIMEO_ID = '76979871';

test('the ID rule matches the database constraint exactly', () => {
  assert.equal(VIDEO_ID_PATTERN.source, '^[A-Za-z0-9_-]{1,64}$');
  for (const id of [YT_ID, VIMEO_ID, 'a', 'A'.repeat(64), '_-_']) {
    assert.equal(isValidVideoId(id), true, id);
  }
  for (const id of [
    '', 'A'.repeat(65), 'has space', 'a/b', '../x', 'a?b=1', 'a#b', 'a.b', 'é', 'a%2F',
    'a\nb', null, undefined, 42, {}, [],
  ]) {
    assert.equal(isValidVideoId(id), false, String(id));
  }
});

test('only youtube and vimeo are supported providers', () => {
  assert.equal(isSupportedProvider('youtube'), true);
  assert.equal(isSupportedProvider('vimeo'), true);
  for (const provider of ['YouTube', 'VIMEO', 'dailymotion', 'wistia', '', null, undefined, 1, 'constructor', '__proto__', 'toString']) {
    assert.equal(isSupportedProvider(provider), false, String(provider));
  }
});

test('embed URLs use only the approved origins and privacy options', () => {
  assert.deepEqual(VIDEO_EMBED_ORIGINS, {
    youtube: 'https://www.youtube-nocookie.com',
    vimeo: 'https://player.vimeo.com',
  });
  assert.equal(buildEmbedUrl('youtube', YT_ID), `https://www.youtube-nocookie.com/embed/${YT_ID}?rel=0`);
  assert.equal(buildEmbedUrl('vimeo', VIMEO_ID), `https://player.vimeo.com/video/${VIMEO_ID}?dnt=1`);
  assert.equal(buildEmbedUrl('dailymotion', YT_ID), null);
  assert.equal(buildEmbedUrl('youtube', 'bad id'), null);
  assert.equal(buildEmbedUrl('youtube', '../../evil'), null);
  assert.ok(Object.isFrozen(VIDEO_EMBED_ORIGINS));
  assert.ok(Object.isFrozen(VIDEO_FRAME_POLICY));
});

test('every fixture video ID is blocked and never produces an embed', () => {
  const ids = new Set(Object.values(fixtures)
    .filter((body) => body && typeof body === 'object' && body.video)
    .map((body) => body.video.external_id));
  assert.deepEqual([...ids], ['DEMO_VIDEO1']);
  for (const id of ids) {
    assert.equal(isBlockedVideoId(id), true);
    assert.equal(buildEmbedUrl('youtube', id), null);
    assert.equal(buildEmbedUrl('vimeo', id), null);
    assert.equal(isApprovedEmbedUrl(`https://www.youtube-nocookie.com/embed/${id}?rel=0`), false);
  }
  for (const name of ['lesson', 'nullableLesson', 'emptyChildren', 'otherLesson']) {
    assert.deepEqual(
      { status: videoState(fixtures[name].video).status, reason: videoState(fixtures[name].video).reason },
      { status: 'unavailable', reason: VIDEO_UNAVAILABLE_REASON.BLOCKED_ID },
      name,
    );
  }
});

test('placeholder-style IDs are blocked, real-looking IDs are not', () => {
  for (const id of ['DEMO_VIDEO1', 'demo_x', 'Test_clip', 'SAMPLE_1', 'placeholder_video', 'fake_1', 'stub_v', 'example_a']) {
    assert.equal(isBlockedVideoId(id), true, id);
    assert.equal(videoState({ provider: 'youtube', external_id: id, duration_s: 1 }).reason, VIDEO_UNAVAILABLE_REASON.BLOCKED_ID, id);
  }
  for (const id of [YT_ID, VIMEO_ID, 'demo', 'demoVideo1', 'testing123', 'Xdemo_video', 'dQw4w9WgXcQ']) {
    assert.equal(isBlockedVideoId(id), false, id);
  }
  assert.equal(isBlockedVideoId(null), false);
});

test('missing or malformed video data is unavailable with a reason', () => {
  const cases = [
    [null, VIDEO_UNAVAILABLE_REASON.MISSING],
    [undefined, VIDEO_UNAVAILABLE_REASON.MISSING],
    ['youtube', VIDEO_UNAVAILABLE_REASON.MISSING],
    [[], VIDEO_UNAVAILABLE_REASON.MISSING],
    [fixtures.missingVideo.video, VIDEO_UNAVAILABLE_REASON.MISSING],
    [{ provider: 'dailymotion', external_id: YT_ID, duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.UNSUPPORTED_PROVIDER],
    [{ provider: 'YouTube', external_id: YT_ID, duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.UNSUPPORTED_PROVIDER],
    [{ external_id: YT_ID, duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.UNSUPPORTED_PROVIDER],
    [{ provider: 'youtube', external_id: '', duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.INVALID_ID],
    [{ provider: 'youtube', external_id: 'x"onload="y', duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.INVALID_ID],
    [{ provider: 'vimeo', external_id: null, duration_s: 10 }, VIDEO_UNAVAILABLE_REASON.INVALID_ID],
    [{ provider: 'youtube', external_id: 'DEMO_VIDEO1', duration_s: 180 }, VIDEO_UNAVAILABLE_REASON.BLOCKED_ID],
  ];
  for (const [video, reason] of cases) {
    const state = videoState(video);
    assert.equal(state.status, 'unavailable', JSON.stringify(video));
    assert.equal(state.reason, reason, JSON.stringify(video));
    assert.equal(typeof state.message, 'string');
    assert.equal('embedUrl' in state, false);
    assert.ok(Object.isFrozen(state));
  }
});

test('a valid video is available with an approved embed URL', () => {
  const youtube = videoState({ provider: 'youtube', external_id: YT_ID, duration_s: 185 });
  assert.deepEqual(youtube, {
    status: 'available',
    provider: 'youtube',
    externalId: YT_ID,
    embedUrl: `https://www.youtube-nocookie.com/embed/${YT_ID}?rel=0`,
    durationSeconds: 185,
    durationLabel: '3:05',
  });
  assert.ok(isApprovedEmbedUrl(youtube.embedUrl));
  assert.ok(Object.isFrozen(youtube));

  const vimeo = videoState({ provider: 'vimeo', external_id: VIMEO_ID, duration_s: null });
  assert.equal(vimeo.embedUrl, `https://player.vimeo.com/video/${VIMEO_ID}?dnt=1`);
  assert.equal(vimeo.durationSeconds, null);
  assert.equal(vimeo.durationLabel, null);
});

test('durations are formatted, and unknown or unusable durations are hidden', () => {
  assert.equal(formatVideoDuration(180), '3:00');
  assert.equal(formatVideoDuration(59), '0:59');
  assert.equal(formatVideoDuration(7200), '120:00');
  for (const value of [null, undefined, 0, -1, 1.5, '180', Number.NaN, Infinity]) {
    assert.equal(formatVideoDuration(value), null, String(value));
  }
  const state = videoState({ provider: 'youtube', external_id: YT_ID, duration_s: -3 });
  assert.equal(state.status, 'available');
  assert.equal(state.durationLabel, null);
  assert.equal(state.durationSeconds, null);
});

test('embed URL checks reject other hosts, schemes and paths', () => {
  assert.equal(isApprovedEmbedUrl(`https://player.vimeo.com/video/${VIMEO_ID}`), true);
  for (const url of [
    `https://www.youtube.com/embed/${YT_ID}`,
    `https://youtube-nocookie.com/embed/${YT_ID}`,
    `http://www.youtube-nocookie.com/embed/${YT_ID}`,
    `https://www.youtube-nocookie.com.evil.test/embed/${YT_ID}`,
    `https://user:pw@www.youtube-nocookie.com/embed/${YT_ID}`,
    `https://www.youtube-nocookie.com/watch/${YT_ID}`,
    `https://www.youtube-nocookie.com/embed/${YT_ID}/extra`,
    `https://www.youtube-nocookie.com/embed/${YT_ID}#t=1`,
    'https://www.youtube-nocookie.com/embed/',
    `https://player.vimeo.com/embed/${VIMEO_ID}`,
    `javascript:alert(1)`,
    `data:text/html,<p>x</p>`,
    'not a url',
    '',
    null,
  ]) {
    assert.equal(isApprovedEmbedUrl(url), false, String(url));
  }
});

test('the video module creates no DOM nodes and makes no requests', () => {
  const source = readFileSync(new URL('../src/features/learn/english/english-video.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.|createElement|innerHTML|fetch\(|XMLHttpRequest|import\(/);
});
