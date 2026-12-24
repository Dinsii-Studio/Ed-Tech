/**
 * Exit adapter for the games that have their own Back control.
 *
 * On the old website these controls opened `../../games.php` or stepped back
 * in the browser history. Neither exists here: the frame is sandboxed, so the
 * controls would do nothing or load a missing page. The game files must stay
 * unchanged, so the page loads the game's HTML, adds one small script in
 * memory, and shows the result with `srcdoc`. That script turns "leave the
 * site" into a message to the Student App, which then runs its own Back.
 *
 * Everything the game does before it leaves is kept: Alphabet Match still asks
 * "Leave game?", and Whack-a-Mole's Back still pauses a running round.
 */
export const GAME_EXIT_MESSAGE = 'dinsii:game-exit';

const LEAVE = `const leave=()=>parent.postMessage({type:${JSON.stringify(GAME_EXIT_MESSAGE)}},'*');`;

/** Runs `leave` instead of the click on the game's #back control, when `when` is true. */
const onBackClick = (when) => `${LEAVE}
addEventListener('click',(event)=>{
  if(!event.target.closest?.('#back')||!(${when}))return;
  event.preventDefault();event.stopImmediatePropagation();leave();
},true);`;

const ADAPTERS = Object.freeze({
  // Alphabet Match: "Leave game" calls history.back() when there is history.
  history: `${LEAVE}
Object.defineProperty(history,'length',{configurable:true,get:()=>2});
Object.defineProperty(history,'back',{configurable:true,value:leave});`,
  // Coloured Words: a plain link, shown only on the old website's own domains.
  link: onBackClick('true'),
  // Whack-a-Mole: Back pauses or resets a round in progress and leaves otherwise.
  // `state` is the game's own variable (whack-a-mole/script.js).
  'idle-button': onBackClick("state!=='playing'&&state!=='ready'"),
});

/** Text made safe for a double-quoted HTML attribute. */
export const attribute = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/**
 * The game's own HTML, with its two file links made absolute (a `srcdoc` page
 * has no folder of its own) and the adapter placed before the game script.
 * Throws when the HTML does not have the expected links, so a changed game
 * cannot load without its adapter.
 */
export function withExitAdapter(html, url, kind) {
  const adapter = ADAPTERS[kind];
  const style = 'href="style.css"';
  const script = '<script src="script.js">';
  if (!adapter || html.split(style).length !== 2 || html.split(script).length !== 2) {
    throw new Error(`Cannot add the exit adapter to ${url}`);
  }
  return html
    .replace(style, () => `href="${attribute(new URL('style.css', url).href)}"`)
    .replace(script, () => `<script>{${adapter}}</script><script src="${attribute(new URL('script.js', url).href)}">`);
}
