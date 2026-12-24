/**
 * Held Escape guard for games that pause on Escape.
 *
 * A key that is held down repeats. In these games the first Escape opens the
 * pause window and the repeats close and reopen it, so the round can end up
 * running again. Only the repeats are dropped: every separate press still
 * reaches the game. The game files must stay unchanged, so the guard is added
 * in memory and the result is shown with `srcdoc`, like the exit adapter.
 */
import { attribute } from './cognitive-game-exit.js';

export const HELD_ESCAPE = `addEventListener('keydown',(event)=>{
  if(event.key==='Escape'&&event.repeat){event.preventDefault();event.stopImmediatePropagation()}
},true);`;

/**
 * The game's own HTML, with its two file links made absolute (a `srcdoc` page
 * has no folder of its own) and the guard placed before the game script.
 * Throws when the HTML does not have the expected links, so a changed game
 * cannot load without its guard.
 */
export function withHeldEscape(html, url) {
  const style = 'href="style.css"';
  const script = '<script src="script.js">';
  if (html.split(style).length !== 2 || html.split(script).length !== 2) {
    throw new Error(`Cannot add the Escape guard to ${url}`);
  }
  return html
    .replace(style, () => `href="${attribute(new URL('style.css', url).href)}"`)
    .replace(script, () => `<script>{${HELD_ESCAPE}}</script><script src="${attribute(new URL('script.js', url).href)}">`);
}
