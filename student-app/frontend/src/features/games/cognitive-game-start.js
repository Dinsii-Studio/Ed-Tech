/**
 * Start guard for a game that needs the size of its frame when it starts.
 *
 * A browser can run the game's script before the sandboxed frame has a size.
 * Picture Memory works out its background height as width × height ÷ width, so
 * a width of 0 stops the game and leaves a blank screen. The game files must
 * stay unchanged, so the page loads the game's HTML, holds back its script in
 * memory until the frame has a size, and shows the result with `srcdoc`, the
 * same way as the exit adapter.
 *
 * The script is large, so it is requested at once, and requested a second time
 * if the first request fails. The frame then tells the page whether the game
 * started, so the page can keep its loading text or show the load error.
 */
import { HELD_ESCAPE } from './cognitive-game-escape.js';
import { attribute } from './cognitive-game-exit.js';

export const GAME_START_MESSAGE = 'dinsii:game-start';

/**
 * The game's own HTML, with its style link made absolute (a `srcdoc` page has
 * no folder of its own) and its script loaded once the frame has a size. Also
 * drops the repeats of a held Escape key (cognitive-game-escape.js).
 * Throws when the HTML does not have the expected links, so a changed game
 * cannot load without the guard.
 */
export function withSizedStart(html, url) {
  const style = 'href="style.css"';
  const script = '<script src="script.js"></script>';
  if (html.split(style).length !== 2 || html.split(script).length !== 2) {
    throw new Error(`Cannot add the start guard to ${url}`);
  }
  const address = new URL('script.js', url).href;
  const source = JSON.stringify(address).replaceAll('<', '\\u003c');
  return html
    .replace(style, () => `href="${attribute(new URL('style.css', url).href)}"`)
    .replace(script, () => `<link rel="preload" as="script" href="${attribute(address)}"><script>{${HELD_ESCAPE}
const tell=(started)=>parent.postMessage({type:${JSON.stringify(GAME_START_MESSAGE)},started},'*');
const load=(tries)=>{const game=document.createElement('script');game.src=${source};game.onload=()=>tell(true);
  game.onerror=()=>{game.remove();if(tries>1)setTimeout(load,500,tries-1);else tell(false)};document.body.append(game)};
const start=()=>{if(!innerWidth||!innerHeight)setTimeout(start,16);else load(2)};start()}</script>`);
}
