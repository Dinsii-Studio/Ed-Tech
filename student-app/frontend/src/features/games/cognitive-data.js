/**
 * Cognitive Games catalogue: categories, games, art, calm sounds and previews.
 * Generated verbatim from prototype_v38.html (the source of truth for the
 * Cognitive Games experience). Edit the data here; keep names and wording in
 * step with the prototype.
 */
/* eslint-disable max-len */
const cgSvg=b=>`<svg viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">${b}</svg>`;
const CGART={
 simon:cgSvg('<circle cx="32" cy="32" r="30" fill="#1f1f2e"/><path d="M32 32V5A27 27 0 0 1 59 32Z" fill="#22c55e"/><path d="M32 32H59A27 27 0 0 1 32 59Z" fill="#ef4444"/><path d="M32 32V59A27 27 0 0 1 5 32Z" fill="#facc15"/><path d="M32 32H5A27 27 0 0 1 32 5Z" fill="#3b82f6"/><circle cx="32" cy="32" r="8" fill="#1f1f2e"/>'),
 schulte:cgSvg([['#ef4444','#f59e0b','#facc15'],['#22c55e','#06b6d4','#3b82f6'],['#8b5cf6','#ec4899','#f97316']].map((r,y)=>r.map((c,x)=>`<rect x="${4+x*20}" y="${4+y*20}" width="18" height="18" rx="4" fill="${c}"/>`).join('')).join('')),
 tictac:cgSvg('<path d="M24 6V58M40 6V58M6 24H58M6 40H58" stroke="#a78bfa" stroke-width="4" stroke-linecap="round"/><path d="M9 9l10 10M19 9L9 19" stroke="#ec4899" stroke-width="4" stroke-linecap="round"/><circle cx="48" cy="32" r="6" fill="none" stroke="#06b6d4" stroke-width="4"/><path d="M27 43l10 10M37 43L27 53" stroke="#ec4899" stroke-width="4" stroke-linecap="round"/>'),
 g2048:cgSvg('<rect x="3" y="12" width="58" height="40" rx="10" fill="#f59e0b"/><text x="32" y="40" text-anchor="middle" font-family="Quicksand,Arial" font-weight="900" font-size="22" fill="#fff">2048</text>'),
 sudoku:cgSvg('<rect x="4" y="4" width="56" height="56" rx="8" fill="#fff" stroke="#111" stroke-width="3"/><path d="M23 4V60M41 4V60M4 23H60M4 41H60" stroke="#111" stroke-width="2"/><text x="14" y="19" text-anchor="middle" font-size="13" font-weight="900" fill="#111" font-family="Arial">5</text><text x="32" y="37" text-anchor="middle" font-size="13" font-weight="900" fill="#ec4899" font-family="Arial">8</text><text x="50" y="55" text-anchor="middle" font-size="13" font-weight="900" fill="#111" font-family="Arial">3</text>'),
 tetris:cgSvg('<g fill="#a855f7"><rect x="6" y="6" width="16" height="16" rx="3"/><rect x="22" y="6" width="16" height="16" rx="3"/><rect x="38" y="6" width="16" height="16" rx="3"/><rect x="22" y="22" width="16" height="16" rx="3"/></g><g fill="#22c55e"><rect x="6" y="42" width="16" height="16" rx="3"/><rect x="22" y="42" width="16" height="16" rx="3"/></g><g fill="#f59e0b"><rect x="38" y="42" width="16" height="16" rx="3"/><rect x="38" y="26" width="16" height="16" rx="3"/></g>'),
 rubik:cgSvg([['#ef4444','#22c55e','#3b82f6'],['#facc15','#fff','#f97316'],['#3b82f6','#ef4444','#22c55e']].map((r,y)=>r.map((c,x)=>`<rect x="${5+x*19}" y="${5+y*19}" width="17" height="17" rx="3" fill="${c}"/>`).join('')).join('')),
 blocks:cgSvg('<rect x="14" y="44" width="36" height="12" rx="3" fill="#06b6d4"/><rect x="18" y="30" width="28" height="12" rx="3" fill="#3b82f6"/><rect x="22" y="16" width="20" height="12" rx="3" fill="#8b5cf6"/><rect x="26" y="4" width="12" height="10" rx="3" fill="#ec4899"/>'),
 hanoi:cgSvg('<rect x="4" y="54" width="56" height="6" rx="3" fill="#92400e"/><rect x="29" y="8" width="6" height="46" fill="#b45309"/><rect x="12" y="44" width="40" height="9" rx="4" fill="#ef4444"/><rect x="18" y="33" width="28" height="9" rx="4" fill="#f59e0b"/><rect x="23" y="22" width="18" height="9" rx="4" fill="#22c55e"/>'),
 arrow:cgSvg('<path d="M6 24h28V10l24 22-24 22V40H6z" fill="#ff4fa3" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>'),
 nono:cgSvg('<rect x="4" y="4" width="56" height="56" rx="8" fill="#fff"/><g fill="#1f2937"><rect x="22" y="22" width="9" height="9"/><rect x="31" y="22" width="9" height="9"/><rect x="40" y="31" width="9" height="9"/><rect x="22" y="40" width="9" height="9"/><rect x="31" y="31" width="9" height="9"/></g><path d="M22 4V60M31 4V60M40 4V60M49 4V60M4 22H60M4 31H60M4 40H60M4 49H60" stroke="#94a3b8" stroke-width="1.2"/><text x="26" y="15" text-anchor="middle" font-size="9" font-weight="900" fill="#ec4899" font-family="Arial">2</text><text x="13" y="28" text-anchor="middle" font-size="9" font-weight="900" fill="#3b82f6" font-family="Arial">2</text>'),
 patrep:cgSvg('<circle cx="14" cy="14" r="9" fill="#ef4444"/><rect x="37" y="5" width="18" height="18" rx="4" fill="#3b82f6"/><path d="M14 36l10 18H4z" fill="#22c55e"/><circle cx="46" cy="46" r="9" fill="#facc15"/>'),
 jigsaw:cgSvg('<path d="M6 6h20c-4-6 2-10 6-10s10 4 6 10h20v20c6-4 10 2 10 6s-4 10-10 6v20H38c4 6-2 10-6 10s-10-4-6-10H6V38c-6 4-10-2-10-6s4-10 10-6z" transform="translate(2 2) scale(.9)" fill="#22c55e" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>'),
 cwords:cgSvg('<text x="32" y="26" text-anchor="middle" font-size="19" font-weight="900" fill="#ef4444" font-family="Quicksand,Arial">RED</text><text x="32" y="48" text-anchor="middle" font-size="19" font-weight="900" fill="#22c55e" font-family="Quicksand,Arial">BLUE</text>'),
 mole:cgSvg('<ellipse cx="32" cy="50" rx="26" ry="9" fill="#78350f"/><path d="M14 50c0-20 8-30 18-30s18 10 18 30z" fill="#a16207"/><circle cx="25" cy="38" r="3" fill="#111"/><circle cx="39" cy="38" r="3" fill="#111"/><ellipse cx="32" cy="45" rx="5" ry="3.5" fill="#fda4af"/><rect x="44" y="6" width="9" height="26" rx="4" fill="#3b82f6" transform="rotate(25 48 18)"/>')};
const CGC=[
 {n:'Mindfulness',e:'🧘',a:'#ffb84a',b:'#ff8a3d',s:'#c2410c',g:[['Meditation','🧘','#8b7cf6','A calm guided sit to relax your mind.'],['Frequency','🎶','#ffd23f','Tune in to soothing sounds and tones.'],['Fluid','🌊','#38bdf8','Swirl colourful liquids and breathe slowly.'],['Drums','🥁','#ef4444','Tap a gentle rhythm to stay present.'],['Space','🚀','#6366f1','Float through a peaceful starry sky.']]},
 {n:'Breathing exercises',e:'🌬️',a:'#b58bff',b:'#8b5cf6',s:'#5b21b6',g:[['Belly Bee Breathing','🫁','#fb7185','Breathe deep into your tummy.'],['Box Breathing','🟦','#38bdf8','In, hold, out, hold. All for 4 counts.'],['4-7-8 Breathing','🌬️','#34d399','A relaxing pattern to calm down fast.'],['Nadi Shodhana','👃','#f59e0b','Alternate nostril breathing, step by step.'],['Pursed-Lip Breathing','😗','#a78bfa','Slow breaths through gently pursed lips.'],['Wim Hof Method','🧊','#7dd3fc','Power breaths followed by a calm breath hold.']]},
 {n:'Attention',e:'🎯',a:'#ff7aa8',b:'#ff4f7b',s:'#be123c',g:[['Schulte Table','schulte','#f472b6','Find the numbers in order, as fast as you can.'],['Wake a Mole','mole','#facc15','Tap the moles before they hide.'],['Arrow Swipe','arrow','#fda4af','Swipe the way the arrow points.'],['Simon says','simon','#22c55e','Watch the colours and repeat them.'],['Simon voices','simon','#ef4444','Listen to the sounds and repeat them.'],['Pattern Rep','patrep','#fde68a','Remember the pattern and copy it exactly.'],['Nonogram','nono','#e0f2fe','Use the number clues to colour the hidden picture.']]},
 {n:'Reasoning',e:'🤔',a:'#2dd4bf',b:'#14b8a6',s:'#0f766e',g:[['Sudoku','sudoku','#fff','Fill the grid so no number repeats.'],['Tower of Hanoi','hanoi','#fde68a','Move the tower one disc at a time.'],['Chess','♟️','#93c5fd','Think ahead and checkmate the king.'],['2048','g2048','#fed7aa','Slide and merge tiles to reach 2048.'],['Tic Tac Toe','tictac','#e9d5ff','Get three in a row before your rival.'],["Rubik's Cube",'rubik','#bfdbfe','Twist the cube until every side matches.']]},
 {n:'Memory',e:'🧠',a:'#86e07a',b:'#4cc95f',s:'#15803d',g:[['Pair of cards','🃏','#fde68a','Flip cards and find the matching pairs.'],['Memory sequence','🔢','#bfdbfe','Remember longer and longer sequences.'],['Simon says','simon','#22c55e','Watch the colours and repeat them.'],['Simon voices','simon','#ef4444','Listen to the sounds and repeat them.'],['Dual N-back','🧩','#fbcfe8','A classic brain-boosting memory challenge.'],['Number sequence recall','🔢','#bfdbfe','See a number sequence, then type it from memory.'],['Memorize pictures','🖼️','#fde68a','Study the picture, then spot what changed.'],['Find matching emoji','😀','#fef08a','Spot the matching emoji faster than ever.'],['I went to the market','🛒','#fecaca','Remember a growing shopping list.'],['Trivia quiz','🏆','#ddd6fe','Quick questions on lots of topics.'],['Alphabet pair matching','🔤','#bbf7d0','Match the capital and small letters.'],['Pattern Rep','patrep','#fde68a','Remember the pattern and copy it exactly.'],['Nonogram','nono','#e0f2fe','Use the number clues to colour the hidden picture.']]},
 {n:'Coordination',e:'🤹',a:'#ffb84a',b:'#ff8a3d',s:'#c2410c',g:[['Wake a Mole','mole','#facc15','Tap the moles before they hide.'],['Arrow Swipe','arrow','#fda4af','Swipe the way the arrow points.'],['Tower Blocks','blocks','#a5f3fc','Stack the blocks as high as you can.'],['Simon says','simon','#22c55e','Watch the colours and repeat them.'],['Simon voices','simon','#ef4444','Listen to the sounds and repeat them.'],['Nonogram','nono','#e0f2fe','Use the number clues to colour the hidden picture.']]},
 {n:'Visuospatial',e:'🧩',a:'#b58bff',b:'#8b5cf6',s:'#5b21b6',g:[['Tetris','tetris','#ddd6fe','Fit falling blocks into complete lines.'],['Sliding Puzzle','🖼️','#fbcfe8','Slide the pieces to finish the picture.'],["Rubik's Cube",'rubik','#bfdbfe','Twist the cube until every side matches.'],['Tower Blocks','blocks','#a5f3fc','Stack the blocks as high as you can.'],['Schulte Table','schulte','#f472b6','Find the numbers in order, as fast as you can.'],['Jigsaw Puzzle','jigsaw','#bbf7d0','Fit the pieces together to finish the picture.']]},
 {n:'Strategic',e:'♟️',a:'#ff7aa8',b:'#ff4f7b',s:'#be123c',g:[['Chess','♟️','#93c5fd','Think ahead and checkmate the king.'],['Sudoku','sudoku','#fff','Fill the grid so no number repeats.'],['Tower of Hanoi','hanoi','#fde68a','Move the tower one disc at a time.'],['2048','g2048','#fed7aa','Slide and merge tiles to reach 2048.'],['Tic Tac Toe','tictac','#e9d5ff','Get three in a row before your rival.']]},
 {n:'Math Games',e:'➕',a:'#2dd4bf',b:'#14b8a6',s:'#0f766e',g:[['Addition','➕','#fde68a','Add numbers super fast.'],['Subtraction','➖','#bfdbfe','Take away and find the answer.'],['Multiplication','✖️','#fbcfe8','Master your times tables.'],['Division','➗','#bbf7d0','Share equally and divide.'],['Math Quiz','❓','#ddd6fe','Mixed maths questions to test your skills.'],['Math Flashcards','📇','#fed7aa','Flip through quick maths facts and test yourself.']]},
 {n:'Photographic Memory',e:'📸',a:'#86e07a',b:'#4cc95f',s:'#15803d',g:[['Memorize pictures','🖼️','#fde68a','Study the picture, then spot what changed.'],['I went to the market','🛒','#fecaca','Remember a growing shopping list.'],['Simon says','simon','#22c55e','Watch the colours and repeat them.'],['Simon voices','simon','#ef4444','Listen to the sounds and repeat them.'],['Pair of cards','🃏','#fde68a','Flip cards and find the matching pairs.'],['Find matching emoji','😀','#fef08a','Spot the matching emoji faster than ever.'],['Number sequence recall','🔢','#bfdbfe','See a number sequence, then type it from memory.'],['Coloured words','cwords','#fecaca','Name the colour of the ink, not the word!']]},
 {n:'Extras',e:'💡',a:'#c084fc',b:'#a855f7',s:'#6b21a8',g:[["Story's",'📖','#fde68a','Read a story, then answer questions.'],['GK','🌍','#bae6fd','General knowledge for curious minds.'],['Dictation','✍️','#fbcfe8','Listen carefully and write what you hear.'],['5 Senses','👀','#bbf7d0','Explore sight, sound, smell, taste and touch.']]}];
const CGX={neuro:['🧠','Neurobic','Neurobic exercises are small, fun activities that wake up your brain in new ways, like brushing your teeth with the other hand.'],habit:['🌱','Habits','Build brain-healthy daily habits and watch your streak grow.']};
const CGS=[['rain','🌧️','Rain','#60a5fa'],['ocean','🌊','Ocean waves','#38bdf8'],['forest','🌲','Forest birds','#4ade80'],['fire','🔥','Campfire','#fb923c'],['wind','🌬️','Gentle wind','#a5b4fc'],['bowl','🔔','Singing bowl','#fbbf24'],['space','🌌','Deep space','#8b5cf6'],['white','⚪','White noise','#cbd5e1'],['drops','💧','Water drops','#22d3ee'],['drums','🥁','Soft drums','#f87171'],['hz432','🎼','432 Hz tone','#f472b6']];
const CGPREV={Meditation:'bowl',Frequency:'hz432',Fluid:'drops',Drums:'drums',Space:'space'};

/* ---------- public API ---------- */
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Game status values. The prototype marks every catalogue game as coming soon. */
export const GAME_STATUS = Object.freeze({ PLAYABLE: 'playable', COMING_SOON: 'coming-soon' });

/**
 * Links for games that are playable, keyed by game name (the prototype's
 * CGLINK). A linked game opens its page instead of the coming-soon dialog.
 * Kept as a literal hash so this data module has no page imports.
 */
export const GAME_LINKS = Object.freeze({
  'Memory sequence': '#/student/cognitive/memory-sequence',
  'Adaptive Training': '#/student/cognitive/adaptive-training',
  Addition: '#/student/cognitive/addition',
  Mindfulness: '#/student/cognitive/mindfulness',
  'Schulte Table': '#/student/cognitive/schulte-table',
  // Games on the shared page (cognitive-games.js). Some cards keep the catalogue's own name for the game.
  Nonogram: '#/student/cognitive/nonogram',
  'Pattern Rep': '#/student/cognitive/pattern-rep',
  Sudoku: '#/student/cognitive/sudoku',
  2048: '#/student/cognitive/2048',
  'Tic Tac Toe': '#/student/cognitive/tic-tac-toe',
  Chess: '#/student/cognitive/chess',
  'Tower of Hanoi': '#/student/cognitive/tower-of-hanoi',
  'Sliding Puzzle': '#/student/cognitive/sliding-puzzle',
  'Arrow Swipe': '#/student/cognitive/arrow-swipe',
  'Tower Blocks': '#/student/cognitive/tower-blocks',
  'Whack-a-Mole': '#/student/cognitive/whack-a-mole',
  'Find matching emoji': '#/student/cognitive/emoji-match',
  'Number sequence recall': '#/student/cognitive/sequence-recall',
  'I went to the market': '#/student/cognitive/shopping-spree',
  'Trivia quiz': '#/student/cognitive/trivia-quiz',
  'Pair of cards': '#/student/cognitive/pair-of-cards',
  'Alphabet pair matching': '#/student/cognitive/alphabet-match',
  'Coloured words': '#/student/cognitive/coloured-words',
  'Memorise Emoji': '#/student/cognitive/memorise-emoji',
  'Spot the Difference': '#/student/cognitive/spot-the-difference',
  'Find the New Emoji': '#/student/cognitive/find-the-new-emoji',
  'Jigsaw Puzzle': '#/student/cognitive/zigsa-puzzle',
  'Memorize pictures': '#/student/cognitive/picture-memory',
  'Cube Challenge': '#/student/cognitive/cube-rush',
  Tetris: '#/student/cognitive/tetris',
  // Pranayama breathing exercises (pranayama-page.js).
  'Belly Bee Breathing': '#/student/cognitive/breathing/belly',
  'Box Breathing': '#/student/cognitive/breathing/box',
  '4-7-8 Breathing': '#/student/cognitive/breathing/4-7-8',
  'Deep Breathing': '#/student/cognitive/breathing/deep',
  'Pursed-Lip Breathing': '#/student/cognitive/breathing/lip',
  'Gentle Rhythm Breathing': '#/student/cognitive/breathing/gentle',
});

/**
 * Playable games added to the app after the prototype, kept apart from the
 * verbatim prototype data above. Each is listed in its category directly after
 * the game named in `after` (or at the end when that game is absent), or
 * first in its category when `after` is null.
 */
const INTEGRATED_GAMES = Object.freeze({
  Mindfulness: Object.freeze([
    { after: null, game: ['Mindfulness', '🧘', '#ffe2c2', 'Choose a calming sound, press play and take a quiet break.'] },
  ]),
  Memory: Object.freeze([
    { after: 'Memory sequence', game: ['Adaptive Training', 'adaptive', '#d6f1ff', 'Spot the squares and sounds that repeat. The game grows with you!'] },
    { after: 'Find matching emoji', game: ['Memorise Emoji', '🦋', '#ddd6fe', 'Remember where each emoji goes, then put them back.'] },
    { after: 'Memorise Emoji', game: ['Find the New Emoji', '👀', '#bae6fd', 'Remember the emojis, then spot the new one.'] },
  ]),
  Attention: Object.freeze([
    { after: 'Nonogram', game: ['Spot the Difference', '🔍', '#bbf7d0', 'Compare two pictures and find what is different.'] },
  ]),
  /*
   * Deep Breathing takes Nadi Shodhana's place. Gentle Rhythm Breathing takes
   * the retired "Wim Hof Method" card's place: the exercise is gentle
   * breathing, not the Wim Hof method.
   */
  'Breathing exercises': Object.freeze([
    { after: '4-7-8 Breathing', game: ['Deep Breathing', '🍃', '#86efac', 'Slow breaths in and out with Lumi, at your own pace.'] },
    { after: 'Pursed-Lip Breathing', game: ['Gentle Rhythm Breathing', '🧊', '#7dd3fc', 'Follow a gentle breathing rhythm with Frosty. Breathe comfortably and follow the on-screen guidance.'] },
  ]),
});

/**
 * Prototype cards removed from the student-facing catalogue, by category.
 * Dual N-back: Adaptive Training (above) is the playable N-back game.
 * Nadi Shodhana: no exercise exists, so the card is removed.
 * Wim Hof Method: replaced by Gentle Rhythm Breathing (above); the prototype
 * name and its "breath hold" description do not describe the exercise.
 */
const RETIRED_GAMES = Object.freeze({
  Memory: Object.freeze(['Dual N-back']),
  'Breathing exercises': Object.freeze(['Nadi Shodhana', 'Wim Hof Method']),
});

/**
 * Prototype wording that does not match the playable game, by prototype card
 * name. Kept apart from the verbatim prototype data above.
 */
const CARD_CORRECTIONS = Object.freeze({
  'Wake a Mole': Object.freeze({ name: 'Whack-a-Mole' }),
  'Alphabet pair matching': Object.freeze({ description: 'Flip the cards and match the pairs of letters.' }),
  'Number sequence recall': Object.freeze({ description: 'Remember where the numbers are, then tap them in order.' }),
  "Rubik's Cube": Object.freeze({ name: 'Cube Challenge' }),
  'Memorize pictures': Object.freeze({ description: 'Study the faces, then put each one back in its place.' }),
  'I went to the market': Object.freeze({ description: 'Remember the shopping list, then find everything on it.' }),
});

function corrected([name, art, color, description]) {
  const fix = CARD_CORRECTIONS[name];
  return [fix?.name ?? name, art, color, fix?.description ?? description];
}

function withIntegratedGames(category) {
  const retired = RETIRED_GAMES[category.n] ?? [];
  const games = category.g.filter(([name]) => !retired.includes(name)).map(corrected);
  for (const { after, game } of INTEGRATED_GAMES[category.n] ?? []) {
    const at = games.findIndex(([name]) => name === after);
    games.splice(after === null ? 0 : at < 0 ? games.length : at + 1, 0, game);
  }
  return games;
}

/** Card art for INTEGRATED_GAMES, in the Student App palette. */
const INTEGRATED_ART = {
  adaptive: cgSvg('<rect x="2" y="2" width="60" height="60" rx="14" fill="#eef8ff" stroke="#0b4a9e" stroke-width="3"/>'
    + [0, 1, 2].map((y) => [0, 1, 2].map((x) => `<rect x="${9 + x * 16}" y="${9 + y * 16}" width="14" height="14" rx="4" fill="${x === 2 && y === 0 ? '#ff7a3d' : x === 0 && y === 2 ? '#0b4a9e' : '#cfe6f7'}"/>`).join('')).join('')),
};

/** Inline SVG art keyed by the prototype's art id (simon, sudoku, ...). */
export const GAME_ART = Object.freeze({ ...CGART, ...INTEGRATED_ART });

/** Every category and game from the prototype, in prototype order. */
export const cognitiveCategories = Object.freeze(CGC.map((category, categoryIndex) => Object.freeze({
  id: slug(category.n),
  index: categoryIndex,
  name: category.n,
  icon: category.e,
  colors: Object.freeze([category.a, category.b]),
  shade: category.s,
  games: Object.freeze(withIntegratedGames(category).map(([name, art, color, description], gameIndex) => Object.freeze({
    id: `${slug(category.n)}--${slug(name)}`,
    index: gameIndex,
    name,
    art,
    color,
    description,
    preview: category.n === 'Mindfulness' ? CGPREV[name] ?? null : null,
    link: GAME_LINKS[name] ?? null,
    status: GAME_LINKS[name] ? GAME_STATUS.PLAYABLE : GAME_STATUS.COMING_SOON,
  }))),
})));

/** The two cognitive views reachable from the header, plus the Daily Brain Boost teaser. */
export const cognitiveExtras = Object.freeze({
  ...Object.fromEntries(Object.entries(CGX).map(([key, [icon, name, description]]) => [key, Object.freeze({ icon, name, description })])),
  boost: Object.freeze({ icon: '🌟', name: 'Daily Brain Boost', description: 'Three quick games every day to warm up your brain and earn 💎. Coming soon!' }),
});

/** Calm Sound Garden sounds (synthesised; see cognitive-sounds.js). */
export const calmSounds = Object.freeze(CGS.map(([id, icon, name, color]) => Object.freeze({ id, icon, name, color })));

export const totalGames = (categories = cognitiveCategories) => categories.reduce((sum, category) => sum + category.games.length, 0);

/**
 * Ranked game search over name, category and description (prototype cgFind).
 * Returns [{ category, game, score }] best first.
 */
export function searchGames(query, categories = cognitiveCategories) {
  const text = String(query ?? '').trim().toLowerCase();
  if (!text) return [];
  const tokens = text.split(/\s+/);
  const results = [];
  for (const category of categories) {
    const categoryName = category.name.toLowerCase();
    for (const game of category.games) {
      const name = game.name.toLowerCase();
      const description = game.description.toLowerCase();
      let score = 0;
      if (name.startsWith(text)) score += 6;
      else if (name.includes(text)) score += 4;
      if (categoryName.includes(text)) score += 2;
      if (description.includes(text)) score += 1;
      for (const token of tokens) {
        if (token.length < 2) continue;
        if (name.split(/\W+/).some((word) => word.startsWith(token))) score += 2;
        else if (name.includes(token)) score += 1;
        if (categoryName.includes(token)) score += 1;
        if (description.includes(token)) score += 0.5;
      }
      if (score > 0) results.push({ category, game, score });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}

/** Calm sounds matching a search (prototype cgSnds). */
export function searchSounds(query, sounds = calmSounds) {
  const text = String(query ?? '').trim().toLowerCase();
  if (text.length < 2) return [];
  return sounds.filter((sound) => sound.name.toLowerCase().includes(text) || sound.id.includes(text) || 'sound music relax calm sleep'.includes(text));
}

/** Suggestions shown when the search box is empty or nothing matches. */
export const SEARCH_SUGGESTIONS = Object.freeze(['Memory', 'Sudoku', 'Breathing', 'Math', 'Puzzle', 'Focus', 'Calm sounds']);
export const NO_RESULT_SUGGESTIONS = Object.freeze(['Memory', 'Puzzle', 'Math']);
export const SEARCH_PLACEHOLDERS = Object.freeze(['Search games…', 'Try “memory”', 'Try “sudoku”', 'Try “breathing”', 'Try “math”', 'Try “rain”']);
