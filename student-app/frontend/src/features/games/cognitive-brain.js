/**
 * Expressive brain mascot (SVG, faces, poses) and the animated title designs.
 * Generated verbatim from prototype_v38.html (the source of truth for the
 * Cognitive Games experience). Edit the data here; keep names and wording in
 * step with the prototype.
 */
const cgK=(c,x)=>`<g class="k k-${c}">${x}</g>`,cgD='#2b1840';
const cgEye=(cls,x)=>`<g class="${cls}" transform="translate(${x} 62)">`+
 cgK('open',`<g class="bk"><circle r="6.8" fill="${cgD}"/><circle cx="2.2" cy="-2.4" r="2.5" fill="#fff"/><circle cx="-2" cy="2.2" r="1.2" fill="#fff"/></g>`)+
 cgK('happy',`<path d="M-6 3Q0-6 6 3" fill="none" stroke="${cgD}" stroke-width="3.6" stroke-linecap="round"/>`)+
 cgK('sleep',`<path d="M-6-1Q0 5 6-1" fill="none" stroke="${cgD}" stroke-width="3.2" stroke-linecap="round"/>`)+
 cgK('love',`<path class="hp" d="M0 7C-10-1-7-9 0-3C7-9 10-1 0 7Z" fill="#ef4444" stroke="#991b1b" stroke-width="1.2"/><circle cx="-3" cy="-2" r="1.6" fill="#fff"/>`)+
 cgK('wide',`<circle r="8.6" fill="#fff" stroke="${cgD}" stroke-width="2"/><circle r="3.4" fill="${cgD}"/><circle cx="1" cy="-1" r="1.1" fill="#fff"/>`)+
 cgK('dizzy',`<g class="sp"><path d="M0 0a1.5 1.5 0 0 1 3 0a3 3 0 0 1-6 0a4.5 4.5 0 0 1 9 0a6 6 0 0 1-12 0" fill="none" stroke="${cgD}" stroke-width="1.8" stroke-linecap="round"/></g>`)+
 cgK('star',`<path class="hp" d="M0-8 2.4-2.5 8-2.5 3.6 1.2 5 7 0 3.6-5 7-3.6 1.2-8-2.5-2.4-2.5Z" fill="#fde047" stroke="#b45309" stroke-width="1.4" stroke-linejoin="round"/>`)+
 cgK('think',`<circle r="7" fill="#fff" stroke="${cgD}" stroke-width="1.8"/><circle cx="2.6" cy="-2.6" r="3.3" fill="${cgD}"/><circle cx="3.4" cy="-3.4" r="1" fill="#fff"/>`)+`</g>`;
const cgM=(c,x)=>`<g class="m m-${c}">${x}</g>`,cgS=`fill="none" stroke="${cgD}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"`;
const cgX=(c,x)=>`<g class="xx x-${c}">${x}</g>`,cgSp=(x,y,s,d)=>`<path class="tw" style="animation-delay:${d}s" transform="translate(${x} ${y}) scale(${s})" d="M0-7 2-2 7 0 2 2 0 7-2 2-7 0-2-2Z" fill="#fde047" stroke="#f59e0b" stroke-width=".8"/>`,cgHt=(x,y,s,d)=>`<path class="fl" style="animation-delay:${d}s" transform="translate(${x} ${y}) scale(${s})" d="M0 6C-9-1-6-8 0-3C6-8 9-1 0 6Z" fill="#ff4d8d" stroke="#fff" stroke-width="1"/>`;
const CGBRAIN=`<svg class="cgb" viewBox="0 -14 120 134" width="108" height="119" aria-hidden="true" data-l="open" data-r="open" data-m="smile">
<defs><radialGradient id="cgbg" gradientUnits="userSpaceOnUse" cx="46" cy="34" r="74"><stop offset="0" stop-color="#ffc9e0"/><stop offset=".55" stop-color="#ff8fbd"/><stop offset="1" stop-color="#f0609a"/></radialGradient></defs>
<path d="M14 66A46 46 0 0 1 106 66" fill="none" stroke="#a16207" stroke-width="10" stroke-linecap="round"/><path d="M14 66A46 46 0 0 1 106 66" fill="none" stroke="#fde047" stroke-width="6" stroke-linecap="round"/>
<g class="lg"><path d="M50 90v14M70 90v14" stroke="#7c3aed" stroke-width="5" stroke-linecap="round"/><ellipse cx="47" cy="108" rx="9" ry="5" fill="#fb923c" stroke="#c2410c" stroke-width="2"/><ellipse cx="73" cy="108" rx="9" ry="5" fill="#fb923c" stroke="#c2410c" stroke-width="2"/></g>
<g class="al"><path d="M32 84 19 102" stroke="#d9487f" stroke-width="10.5" stroke-linecap="round"/><path d="M32 84 19 102" stroke="#ff8fbd" stroke-width="6.5" stroke-linecap="round"/><circle class="hd" cx="18" cy="103" r="7" fill="#fff" stroke="#a78bfa" stroke-width="2"/></g>
<g class="ar"><path d="M88 84 101 102" stroke="#d9487f" stroke-width="10.5" stroke-linecap="round"/><path d="M88 84 101 102" stroke="#ff8fbd" stroke-width="6.5" stroke-linecap="round"/><circle class="hd" cx="102" cy="103" r="7" fill="#fff" stroke="#a78bfa" stroke-width="2"/></g>
<g fill="#d9487f" stroke="#d9487f" stroke-width="3"><circle cx="36" cy="58" r="20"/><circle cx="84" cy="58" r="20"/><circle cx="60" cy="40" r="19"/><circle cx="60" cy="74" r="21"/><circle cx="42" cy="78" r="14"/><circle cx="78" cy="78" r="14"/></g>
<g fill="url(#cgbg)"><circle cx="36" cy="58" r="20"/><circle cx="84" cy="58" r="20"/><circle cx="60" cy="40" r="19"/><circle cx="60" cy="74" r="21"/><circle cx="42" cy="78" r="14"/><circle cx="78" cy="78" r="14"/></g>
<g fill="none" stroke="#e0508f" stroke-width="2.2" stroke-linecap="round" opacity=".55"><path d="M40 38q8-3 11 6M80 38q-8-3-11 6M23 58q6-5 11 0M97 58q-6-5-11 0M60 22q4 8-1 14"/></g>
<ellipse cx="42" cy="34" rx="10" ry="5" transform="rotate(-30 42 34)" fill="#fff" opacity=".4"/>
<rect x="5" y="52" width="16" height="27" rx="8" fill="#f43f5e" stroke="#9f1239" stroke-width="2.2"/><rect x="99" y="52" width="16" height="27" rx="8" fill="#f43f5e" stroke="#9f1239" stroke-width="2.2"/><rect x="8" y="56" width="4" height="12" rx="2" fill="#fff" opacity=".5"/><rect x="102" y="56" width="4" height="12" rx="2" fill="#fff" opacity=".5"/>
<g stroke="#8b3a62" stroke-width="2.6" fill="none" stroke-linecap="round"><path class="bw b-up" d="M40 50Q47 44 54 49M66 49Q73 44 80 50"/><path class="bw b-think" d="M40 52Q47 50 54 52M66 47Q73 41 80 47"/></g>
<ellipse class="ck" cx="36" cy="73" rx="6.5" ry="4" fill="#ff4d8d"/><ellipse class="ck" cx="84" cy="73" rx="6.5" ry="4" fill="#ff4d8d"/>
${cgEye('L',47)}${cgEye('R',73)}
<g class="sg"><rect x="35" y="55" width="24" height="16" rx="6" fill="#111827"/><rect x="61" y="55" width="24" height="16" rx="6" fill="#111827"/><path d="M59 60h2M35 59 30 56M85 59l5-3" stroke="#111827" stroke-width="2.6"/><path d="M39 58l6-1M65 58l6-1" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".7"/></g>
${cgM('smile',`<path d="M52 75Q60 85 68 75" ${cgS}/>`)}
${cgM('grin',`<path d="M50 73Q60 75 70 73Q68 88 60 88Q52 88 50 73Z" fill="#7f1d3a" stroke="${cgD}" stroke-width="2.4" stroke-linejoin="round"/><path d="M52 74Q60 76 68 74L67.4 77.4Q60 79 52.6 77.4Z" fill="#fff"/><path d="M54 84Q60 80 66 84Q64 88 60 88Q56 88 54 84Z" fill="#ff7b9c"/>`)}
${cgM('o',`<ellipse cx="60" cy="80" rx="4.4" ry="5.6" fill="#7f1d3a" stroke="${cgD}" stroke-width="2.4"/>`)}
${cgM('think',`<path d="M54 81Q60 78 67 80" ${cgS}/>`)}
${cgM('smirk',`<path d="M52 79Q62 83 69 74" ${cgS}/>`)}
${cgM('tongue',`<path d="M57 79v6a3.2 3.2 0 0 0 6.4 0v-6" fill="#ff6b8b" stroke="${cgD}" stroke-width="2"/><path d="M52 75Q60 83 68 75" ${cgS}/>`)}
${cgM('wavy',`<path d="M52 81q4-4 8 0t8 0" ${cgS}/>`)}
${cgM('small',`<path d="M56 78Q60 82 64 78" ${cgS}/>`)}
${cgM('z',`<ellipse class="br" cx="60" cy="80" rx="3.2" ry="2.6" fill="#7f1d3a"/>`)}
${cgX('stars',cgSp(14,24,1.1,0)+cgSp(106,30,.9,.5)+cgSp(100,-4,.7,1)+cgSp(16,92,.7,.8))}
${cgX('hearts',cgHt(104,30,1.1,0)+cgHt(14,28,.9,.6)+cgHt(110,6,.7,1.2))}
${cgX('q',`<text class="fl" x="90" y="18" font-size="30" font-weight="900" fill="#fff" stroke="#7c3aed" stroke-width="2" paint-order="stroke" font-family="Quicksand,sans-serif">?</text><circle cx="84" cy="30" r="2" fill="#fff"/><circle cx="80" cy="38" r="1.3" fill="#fff"/>`)}
${cgX('bulb',`<g class="gl"><path d="M60 -12v-3M48-8l-3-3M72-8l3-3M44 2h-4M76 2h4" stroke="#fde047" stroke-width="2.4" stroke-linecap="round"/><circle cx="60" cy="2" r="9" fill="#fde047" stroke="#f59e0b" stroke-width="2"/><rect x="55" y="10" width="10" height="5" rx="1.5" fill="#9ca3af"/><path d="M57 0q3-4 6 0" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></g>`)}
${cgX('zzz',`<text class="fl" x="88" y="22" font-size="16" font-weight="900" fill="#fff" stroke="#6366f1" stroke-width="1.6" paint-order="stroke">Z</text><text class="fl" style="animation-delay:.6s" x="99" y="10" font-size="12" font-weight="900" fill="#fff" stroke="#6366f1" stroke-width="1.4" paint-order="stroke">z</text><text class="fl" style="animation-delay:1.2s" x="108" y="0" font-size="9" font-weight="900" fill="#fff" stroke="#6366f1" stroke-width="1.2" paint-order="stroke">z</text>`)}
${cgX('swirl',`<g class="or">${cgSp(60,-9,.8,0)}${cgSp(88,6,.8,0)}${cgSp(32,6,.8,0)}</g>`)}
${cgX('notes',`<text class="fl" x="96" y="26" font-size="20" fill="#fff" stroke="#7c3aed" stroke-width="1.2" paint-order="stroke">♪</text><text class="fl" style="animation-delay:.8s" x="6" y="22" font-size="18" fill="#fde047" stroke="#b45309" stroke-width="1" paint-order="stroke">♫</text>`)}
</svg>`;
const CGE={happy:{l:'open',r:'open',m:'smile'},joy:{l:'happy',r:'happy',m:'grin',x:'stars'},wink:{l:'open',r:'happy',m:'smile'},love:{l:'love',r:'love',m:'smile',x:'hearts',hot:1},wow:{l:'wide',r:'wide',m:'o',b:'up',x:'stars'},think:{l:'think',r:'think',m:'think',b:'think',x:'q'},idea:{l:'wide',r:'wide',m:'grin',b:'up',x:'bulb'},cool:{l:'cool',r:'cool',m:'smirk',x:'notes'},sleepy:{l:'sleep',r:'sleep',m:'z',x:'zzz'},dizzy:{l:'dizzy',r:'dizzy',m:'wavy',x:'swirl'},silly:{l:'open',r:'happy',m:'tongue'},starry:{l:'star',r:'star',m:'grin',x:'stars'},shy:{l:'open',r:'open',m:'small',hot:1},proud:{l:'happy',r:'happy',m:'smile',x:'stars',hot:1}};
const CGQ=[['happy','wave','Hi friend! 👋'],['joy','jump','Let’s train! 🎉'],['think','nod','Hmm… 🤔'],['idea','pop','Idea! 💡'],['cool','flex','Brain power! 💪'],['love','dance','I love puzzles! 💖'],['wow','zoom','Wow! ✨'],['silly','shake','Hehe 😜'],['starry','spin','Whee! ⭐'],['shy','nod','Aww, thanks! 😊'],['sleepy','sleep','Zzz… so sleepy'],['dizzy','dizzy','Whoa… dizzy! 😵'],['proud','cheer','You are doing great! 🌟'],['wink','wave','Ready to play? 😉']];
const CGAK={jump:[[{transform:'none'},{transform:'translateY(0) scale(1.12,.86)',offset:.15},{transform:'translateY(-16px) scale(.92,1.1)',offset:.4},{transform:'translateY(0) scale(1.1,.88)',offset:.7},{transform:'translateY(-14px) scale(.96,1.05)',offset:.85},{transform:'none'}],{duration:1100}],
 nod:[[{transform:'none'},{transform:'translateY(7px) rotate(3deg)'},{transform:'none'},{transform:'translateY(7px) rotate(-3deg)'},{transform:'none'}],{duration:1400}],
 pop:[[{transform:'scale(1)'},{transform:'scale(1.3) rotate(-6deg)'},{transform:'scale(.95)'},{transform:'scale(1)'}],{duration:800,easing:'cubic-bezier(.3,1.6,.5,1)'}],
 flex:[[{transform:'none'},{transform:'scale(1.15)'},{transform:'scale(1.04)'},{transform:'scale(1.18)'},{transform:'none'}],{duration:1500}],
 dance:[[{transform:'rotate(-10deg) translateX(-6px)'},{transform:'rotate(10deg) translateX(6px)'}],{duration:420,iterations:5,direction:'alternate',easing:'ease-in-out'}],
 zoom:[[{transform:'none'},{transform:'scale(1.2) translateY(4px)'},{transform:'scale(1.2) translateY(4px)'},{transform:'none'}],{duration:1600,easing:'ease-in-out'}],
 shake:[[{transform:'none'},{transform:'translateX(-7px) rotate(-4deg)'},{transform:'translateX(7px) rotate(4deg)'},{transform:'translateX(-6px) rotate(-3deg)'},{transform:'translateX(6px) rotate(3deg)'},{transform:'none'}],{duration:800}],
 spin:[[{transform:'translateY(0) rotate(0)'},{transform:'translateY(-12px) rotate(180deg)'},{transform:'translateY(0) rotate(360deg)'}],{duration:1000,easing:'ease-in-out'}],
 sleep:[[{transform:'none'},{transform:'rotate(9deg) translateY(4px)'},{transform:'none'}],{duration:2600,easing:'ease-in-out'}],
 dizzy:[[{transform:'rotate(-12deg)'},{transform:'rotate(12deg)'}],{duration:450,iterations:6,direction:'alternate',easing:'ease-in-out'}],
 cheer:[[{transform:'none'},{transform:'translateY(-10px)'},{transform:'none'}],{duration:600,iterations:3}],
 wave:[[{transform:'rotate(-4deg)'},{transform:'rotate(4deg)'}],{duration:500,iterations:4,direction:'alternate',easing:'ease-in-out'}]};
const CGAC={wave:'a-wave',flex:'a-flex',cheer:'a-cheer',dance:'a-dance',spin:'a-cheer'};
const CGTN=['Rainbow wave','Drop & bounce','Neon glow','Typewriter','3D flip','Jelly pop','Gold shine','Spin zoom','Slide & skew','Sticker pop','Glitch','Balloons','Fire','Rubber stretch','Rainbow flow'];
const CGLC=['#fde047','#ff9ec7','#7dd3fc','#86efac','#fdba74','#e9d5ff'];

/* ---------- public API ---------- */
export const BRAIN_SVG = CGBRAIN;
export const brainQuotes = CGQ;
export const titleDesignNames = CGTN;

/** CSS that shows only the eyes / mouth / extras chosen by the data-* attributes. */
export function brainStateCss() {
  let css = '.cgb .k,.cgb .m,.cgb .xx,.cgb .bw,.cgb .sg{display:none}';
  ['open', 'happy', 'sleep', 'love', 'wide', 'dizzy', 'star', 'think'].forEach((k) => { css += `.cgb[data-l=${k}] .L .k-${k},.cgb[data-r=${k}] .R .k-${k}{display:inline}`; });
  ['smile', 'grin', 'o', 'think', 'smirk', 'tongue', 'wavy', 'small', 'z'].forEach((k) => { css += `.cgb[data-m=${k}] .m-${k}{display:inline}`; });
  ['stars', 'hearts', 'q', 'bulb', 'zzz', 'swirl', 'notes'].forEach((k) => { css += `.cgb[data-x=${k}] .x-${k}{display:inline}`; });
  css += '.cgb[data-b=up] .b-up,.cgb[data-b=think] .b-think,.cgb[data-l=cool] .sg{display:inline}';
  return css;
}

/** Applies one [expression, pose, speech] quote to the mascot. */
export function setBrainQuote(svg, wrap, bubble, [expression, pose, text], reduce = false) {
  const face = CGE[expression];
  if (!svg || !face) return;
  svg.dataset.l = face.l;
  svg.dataset.r = face.r;
  svg.dataset.m = face.m;
  svg.dataset.x = face.x || '';
  svg.dataset.b = face.b || '';
  svg.setAttribute('class', `cgb${face.hot ? ' hot' : ''}${reduce || !CGAC[pose] ? '' : ` ${CGAC[pose]}`}`);
  if (wrap?.getAnimations) {
    wrap.getAnimations().forEach((animation) => animation.cancel());
    const keyframes = CGAK[pose];
    if (keyframes && !reduce && wrap.animate) wrap.animate(keyframes[0], { fill: 'none', ...keyframes[1] });
  }
  if (bubble) {
    bubble.textContent = text;
    bubble.classList.remove('on');
    void bubble.offsetWidth;
    bubble.classList.add('on');
  }
}

/** "Cognitive / Games!" split into animated letters. */
export function titleHTML(random = Math.random) {
  const word = (text, offset) => [...text].map((ch, i) => `<span style="--i:${offset + i};--lc:${CGLC[(offset + i) % CGLC.length]};--r:${(random() * 2 - 1).toFixed(2)}">${ch}</span>`).join('');
  return `<span class="ln ln1" aria-hidden="true">${word('Cognitive', 0)}</span><span class="ln ln2" aria-hidden="true">${word('Games!', 9)}</span>`;
}

/** Next title design; a different one every time the page opens (stored in localStorage). */
export function nextTitleDesign() {
  let n;
  try {
    n = Number(localStorage.getItem('ma_cgt'));
    if (!(n >= 0) || localStorage.getItem('ma_cgt') === null) n = Math.floor(Math.random() * CGTN.length);
  } catch { n = Math.floor(Math.random() * CGTN.length); }
  n = (n + 1) % CGTN.length;
  try { localStorage.setItem('ma_cgt', String(n)); } catch { /* storage is optional */ }
  return n;
}
