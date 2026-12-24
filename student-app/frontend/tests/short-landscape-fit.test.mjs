import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SHORT_LANDSCAPE, SMALL_PORTRAIT, fitShortLandscape, landscapeScale, navSpace } from '../src/features/games/short-landscape-fit.js';

const games = new URL('../src/features/games/', import.meta.url);
const read = (name) => readFileSync(new URL(name, games), 'utf8');

/** Runs the fit with a stand-in for the browser's media query. */
function fit(matches, clientHeight, gameHeight, style = {}) {
  const original = globalThis.matchMedia;
  let asked;
  globalThis.matchMedia = (query) => { asked = query; return { matches }; };
  try {
    const frame = { style };
    fitShortLandscape({ clientHeight }, frame, gameHeight);
    return { style: frame.style, asked };
  } finally {
    globalThis.matchMedia = original;
  }
}

test('landscape scale shows the whole game height and never enlarges it', () => {
  assert.equal(landscapeScale(588, 294), 0.5);
  assert.equal(landscapeScale(588, 588), 1);
  assert.equal(landscapeScale(588, 900), 1);
  assert.equal(landscapeScale(588, 0), 1);
});

test('phone landscape scales the frame and fills the stage', () => {
  const { style, asked } = fit(true, 235, 470);
  assert.equal(asked, SHORT_LANDSCAPE);
  assert.deepEqual(style, { width: '200%', height: '200%', transformOrigin: '0 0', transform: 'scale(0.5)' });
});

test('every other screen keeps the full-size frame, also after rotating back', () => {
  const { style } = fit(false, 235, 470, { width: '200%', height: '200%', transformOrigin: '0 0', transform: 'scale(0.5)' });
  assert.deepEqual(style, { width: '', height: '', transformOrigin: '', transform: '' });
});

test('only a page that asks for it is scaled on the smallest portrait phones', () => {
  const original = globalThis.matchMedia;
  globalThis.matchMedia = (query) => ({ matches: query === SMALL_PORTRAIT });
  try {
    const memory = { style: {} };
    fitShortLandscape({ clientHeight: 276 }, memory, 588, 552);
    assert.equal(memory.style.transform, 'scale(0.5)');
    const adaptive = { style: {} };
    fitShortLandscape({ clientHeight: 276 }, adaptive, 505);
    assert.equal(adaptive.style.transform, '');
  } finally {
    globalThis.matchMedia = original;
  }
  const css = read('cognitive.css').replaceAll('\r\n', '\n');
  assert.ok(css.includes(`@media ${SMALL_PORTRAIT} {\n  .app-shell--game:has(.sq-page) .student-nav { display: none; }`));
  assert.match(read('memory-sequence-page.js'), /'ms-page sl-page sq-page'/);
  assert.ok(!read('adaptive-training-page.js').includes('sq-page'));
});

test('nav space is measured while the nav shows and 0 while it is hidden or missing', () => {
  const nav = (shown) => ({ getClientRects: () => (shown ? [{}] : []), getBoundingClientRect: () => ({ top: shown ? 760.5 : 0 }) });
  assert.equal(navSpace(nav(true), 844), 84);
  assert.equal(navSpace(nav(false), 390), 0);
  assert.equal(navSpace(null, 390), 0);
});

test('the stylesheet hides the nav for the same screens, and only on the two fitted pages', () => {
  const css = read('cognitive.css').replaceAll('\r\n', '\n');
  assert.ok(css.includes(`@media ${SHORT_LANDSCAPE} {\n  .app-shell--game:has(.sl-page) .student-nav { display: none; }`));
  for (const page of ['memory-sequence-page.js', 'adaptive-training-page.js']) assert.match(read(page), /'ms-page[^']* ?sl-page[ ']/, page);
  for (const page of ['addition-page.js', 'mindfulness-page.js', 'schulte-table-page.js', 'pranayama-page.js', 'cognitive-game-page.js']) assert.ok(!read(page).includes('sl-page'), page);
});
