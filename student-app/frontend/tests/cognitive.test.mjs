import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
  GAME_ART,
  calmSounds,
  cognitiveCategories,
  cognitiveExtras,
  searchGames,
  searchSounds,
  totalGames,
} from '../src/features/games/cognitive-data.js';
import { brainQuotes, titleDesignNames } from '../src/features/games/cognitive-brain.js';
import {
  getCognitiveView,
  headerViewSlots,
  onCognitiveViewChange,
  resetCognitiveView,
  setCognitiveView,
} from '../src/features/games/cognitive-view.js';
import { HEADER_MODES, headerModeFor } from '../src/shared/layouts/student-layout.js';

beforeEach(() => resetCognitiveView());

// Prototype counts; Memory gains Adaptive Training and retires Dual N-back (13 + 1 - 1);
// Mindfulness gains the playable Mindfulness player (5 + 1).
test('catalogue reproduces every prototype category in order with its game count', () => {
  assert.deepEqual(cognitiveCategories.map(({ name, games }) => [name, games.length]), [
    ['Mindfulness', 6],
    ['Breathing exercises', 6],
    ['Attention', 8],
    ['Reasoning', 6],
    ['Memory', 15],
    ['Coordination', 6],
    ['Visuospatial', 6],
    ['Strategic', 5],
    ['Math Games', 6],
    ['Photographic Memory', 8],
    ['Extras', 4],
  ]);
  assert.equal(totalGames(), 76);
});

test('every game has a name, art, colour and description, and SVG art ids resolve', () => {
  for (const category of cognitiveCategories) {
    assert.equal(category.colors.length, 2);
    for (const game of category.games) {
      assert.ok(game.name && game.description && game.color && game.art, game.name);
      if (/^[a-z0-9]+$/.test(game.art)) assert.ok(GAME_ART[game.art], `${game.name} art ${game.art}`);
    }
  }
  const ids = cognitiveCategories.flatMap(({ games }) => games.map(({ id }) => id));
  assert.equal(new Set(ids).size, ids.length);
});

test('statuses: exactly the integrated games are playable, every other catalogue game is coming soon', () => {
  const games = cognitiveCategories.flatMap(({ games }) => games);
  assert.deepEqual(games.filter((game) => game.status === 'playable').map(({ id }) => id), ['mindfulness--mindfulness',
    'breathing-exercises--belly-bee-breathing', 'breathing-exercises--box-breathing', 'breathing-exercises--4-7-8-breathing',
    'breathing-exercises--deep-breathing', 'breathing-exercises--pursed-lip-breathing', 'breathing-exercises--gentle-rhythm-breathing',
    'attention--schulte-table', 'attention--whack-a-mole', 'attention--arrow-swipe', 'attention--pattern-rep', 'attention--nonogram',
    'attention--spot-the-difference',
    'reasoning--sudoku', 'reasoning--tower-of-hanoi', 'reasoning--chess', 'reasoning--2048', 'reasoning--tic-tac-toe', 'reasoning--cube-challenge',
    'memory--pair-of-cards', 'memory--memory-sequence', 'memory--adaptive-training', 'memory--number-sequence-recall',
    'memory--memorize-pictures', 'memory--find-matching-emoji', 'memory--memorise-emoji', 'memory--find-the-new-emoji', 'memory--i-went-to-the-market', 'memory--trivia-quiz', 'memory--alphabet-pair-matching',
    'memory--pattern-rep', 'memory--nonogram',
    'coordination--whack-a-mole', 'coordination--arrow-swipe', 'coordination--tower-blocks', 'coordination--nonogram',
    'visuospatial--tetris', 'visuospatial--sliding-puzzle', 'visuospatial--cube-challenge', 'visuospatial--tower-blocks',
    'visuospatial--schulte-table', 'visuospatial--jigsaw-puzzle',
    'strategic--chess', 'strategic--sudoku', 'strategic--tower-of-hanoi', 'strategic--2048', 'strategic--tic-tac-toe',
    'math-games--addition',
    'photographic-memory--memorize-pictures', 'photographic-memory--i-went-to-the-market', 'photographic-memory--pair-of-cards', 'photographic-memory--find-matching-emoji',
    'photographic-memory--number-sequence-recall', 'photographic-memory--coloured-words']);
  assert.equal(games.filter((game) => game.status === 'coming-soon').length, 22);
});

test('mindfulness previews and the calm sound garden match the prototype', () => {
  // The integrated Mindfulness player card comes first and has no synthesised preview;
  // the five prototype cards keep theirs.
  const [player, ...prototypeCards] = cognitiveCategories[0].games;
  assert.deepEqual([player.name, player.preview], ['Mindfulness', null]);
  const previews = Object.fromEntries(prototypeCards.map(({ name, preview }) => [name, preview]));
  assert.deepEqual(previews, { Meditation: 'bowl', Frequency: 'hz432', Fluid: 'drops', Drums: 'drums', Space: 'space' });
  assert.equal(calmSounds.length, 11);
  assert.ok(Object.values(previews).every((id) => calmSounds.some((sound) => sound.id === id)));
  assert.deepEqual(Object.keys(cognitiveExtras).sort(), ['boost', 'habit', 'neuro']);
});

test('search ranks name matches first and finds categories, descriptions and sounds', () => {
  assert.equal(searchGames('  ').length, 0);
  assert.equal(searchGames('sudoku')[0].game.name, 'Sudoku');
  assert.ok(searchGames('breathing').some(({ category }) => category.name === 'Breathing exercises'));
  assert.ok(searchGames('checkmate').some(({ game }) => game.name === 'Chess'));
  assert.equal(searchGames('zzzqqq').length, 0);
  assert.deepEqual(searchSounds('rain').map(({ id }) => id), ['rain']);
  assert.equal(searchSounds('r').length, 0);
});

test('brain mascot has its quotes and 15 title designs', () => {
  assert.ok(brainQuotes.length >= 10);
  assert.equal(titleDesignNames.length, 15);
});

test('header configuration per page', () => {
  assert.equal(headerModeFor('/student/today'), 'learning');
  assert.equal(headerModeFor('/student/learn'), 'learning');
  assert.equal(headerModeFor('/student/cognitive'), 'cognitive');
  for (const path of ['/student/ranks', '/student/progress', '/student/shop']) assert.equal(headerModeFor(path), null);
  assert.equal(headerModeFor('/student/profile'), 'learning');
  assert.equal(headerModeFor('/student/cognitive/memory-sequence'), null);
  assert.equal(headerModeFor('/student/cognitive/adaptive-training'), null);
  assert.equal(headerModeFor('/student/cognitive/addition'), null);
  assert.equal(headerModeFor('/student/cognitive/mindfulness'), null);
  assert.equal(headerModeFor('/student/cognitive/schulte-table'), null);
  for (const id of ['belly', 'box', '4-7-8', 'deep', 'lip', 'gentle']) assert.equal(headerModeFor(`/student/cognitive/breathing/${id}`), null);
  // 17 listed by hand, plus the 25 games on the shared page (cognitive-games.test.mjs).
  assert.equal(Object.keys(HEADER_MODES).length, 42);
});

test('cognitive view selectors show Neurobic + Habits and always offer a way back', () => {
  assert.equal(getCognitiveView(), 'games');
  assert.deepEqual(headerViewSlots(), ['neuro', 'habit']);
  const seen = [];
  onCognitiveViewChange((view, previous) => seen.push([previous, view]));
  assert.equal(setCognitiveView('neuro'), true);
  assert.deepEqual(headerViewSlots(), ['games', 'habit']);
  assert.equal(setCognitiveView('neuro'), false);
  setCognitiveView('habit');
  assert.deepEqual(headerViewSlots(), ['neuro', 'games']);
  assert.deepEqual(seen, [['games', 'neuro'], ['neuro', 'habit']]);
  assert.throws(() => setCognitiveView('chapters'), RangeError);
});
