/**
 * Short screen sizing for the game pages that keep the bottom nav on every
 * other screen (Memory Sequence and Adaptive Training).
 *
 * The nav is hidden there (.sl-page in cognitive.css), and the frame gets at
 * least the height the game needs to show a whole round, scaled down to the
 * space there is. Memory Sequence does the same on the smallest portrait phones
 * (.sq-page), where its tour card needs the height. The game itself is not changed: it only sees a taller window.
 */

/** Phone landscape. Keep in step with the .sl-page rule in cognitive.css. */
export const SHORT_LANDSCAPE = '(orientation: landscape) and (max-height: 500px)';

/** Smallest portrait phones (320×568 and 320×640). Keep in step with the .sq-page rule in cognitive.css. */
export const SMALL_PORTRAIT = '(orientation: portrait) and (max-width: 340px) and (max-height: 640px)';

/** Height the floating bottom nav takes from the page: 0 while it is hidden. */
export function navSpace(nav, windowHeight) {
  if (!nav?.getClientRects().length) return 0;
  return Math.max(0, Math.ceil(windowHeight - nav.getBoundingClientRect().top));
}

/** Scale that shows `gameHeight` px of the game in `height` px. Never enlarges. */
export function landscapeScale(gameHeight, height) {
  return height > 0 && height < gameHeight ? height / gameHeight : 1;
}

/**
 * Fits the frame to its stage in phone landscape and, given a `portraitHeight`,
 * on the smallest portrait phones. Leaves it at full size on every other screen.
 */
export function fitShortLandscape(stage, frame, gameHeight, portraitHeight = 0) {
  const matches = (query) => globalThis.matchMedia(query).matches;
  let needed = 0;
  if (matches(SHORT_LANDSCAPE)) needed = gameHeight;
  else if (portraitHeight && matches(SMALL_PORTRAIT)) needed = portraitHeight;
  const scale = landscapeScale(needed, stage.clientHeight);
  const size = scale < 1 ? `${100 / scale}%` : '';
  Object.assign(frame.style, { width: size, height: size, transformOrigin: scale < 1 ? '0 0' : '', transform: scale < 1 ? `scale(${scale})` : '' });
}
