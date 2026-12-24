import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
  JOURNEY_STEPS,
  addRewards,
  claimDailyChest,
  completeJourneyStep,
  getState,
  isChapterUnlocked,
  isDailyChestReady,
  levelFor,
  markSpinUsed,
  resetStudentStore,
  setChapter,
  setSubject,
  spendDiamonds,
  subjectPercent,
  subscribe,
} from '../src/shared/state/student-store.js';
import { journeySubjects, chapterSteps } from '../src/features/learn/journey-data.js';
import { pickSpinPrize, spinPrizes, stickerCatalog } from '../src/features/today/today-data.js';
import { standings, leaguePlayers } from '../src/features/leaderboard/ranks-data.js';
import { cartTotals, diamondPrice, priceOf, shopProducts, DEAL_ID, FREE_DELIVERY_FROM } from '../src/features/shop/shop-data.js';
import { cognitiveCategories, searchGames } from '../src/features/games/cognitive-data.js';
import { achievements, studentTotals } from '../src/features/progress/progress-page.js';
import { nextMilestones } from '../src/features/profile/profile-page.js';
import { monthlyPrice } from '../src/features/subscriptions/subscription-page.js';

beforeEach(() => resetStudentStore());

test('rewards update XP, today XP and diamonds, and report level-ups', () => {
  const start = getState();
  const changes = [];
  const unsubscribe = subscribe((_, change) => changes.push(change.type));
  const toNext = 500 - (start.xp % 500);
  const result = addRewards({ xp: toNext, diamonds: 5 });
  unsubscribe();
  assert.equal(getState().xp, start.xp + toNext);
  assert.equal(getState().xpToday, start.xpToday + toNext);
  assert.equal(getState().diamonds, start.diamonds + 5);
  assert.equal(result.levelUp, true);
  assert.equal(result.level, levelFor(start.xp) + 1);
  assert.deepEqual(changes, ['rewards']);
  assert.throws(() => addRewards({ xp: -1 }), RangeError);
});

test('diamonds cannot be overspent', () => {
  const { diamonds } = getState();
  assert.equal(spendDiamonds(diamonds + 1), false);
  assert.equal(spendDiamonds(10), true);
  assert.equal(getState().diamonds, diamonds - 10);
});

test('journey steps complete in order and finishing a chapter unlocks the next', () => {
  setSubject('science');
  assert.equal(isChapterUnlocked(1), false);
  assert.throws(() => completeJourneyStep(0, 2), /earlier steps/);
  for (let step = 0; step < JOURNEY_STEPS; step += 1) completeJourneyStep(0, step);
  assert.equal(isChapterUnlocked(1), true);
  assert.throws(() => completeJourneyStep(2, 0), /locked/);
  setChapter(1);
  assert.equal(getState().chapterIndex, 1);
  const science = journeySubjects.find(({ id }) => id === 'science');
  assert.equal(subjectPercent('science'), Math.round(JOURNEY_STEPS / (science.chapters.length * JOURNEY_STEPS) * 100));
});

test('chapter steps report done, current and locked states', () => {
  assert.deepEqual(chapterSteps(2).map(({ status }) => status), ['done', 'done', 'current', 'locked', 'locked']);
  for (const subject of journeySubjects) {
    for (const chapter of subject.chapters) {
      for (const question of chapter.questions) assert.ok(question.options.includes(question.answer));
    }
  }
});

test('treasure room chest stays locked until the daily XP goal, then opens once with a sticker', () => {
  const { xpToday, xpTarget } = getState();
  assert.ok(xpToday < xpTarget);
  assert.equal(isDailyChestReady(), false);
  assert.equal(claimDailyChest(), false);
  addRewards({ xp: xpTarget - xpToday });
  assert.equal(isDailyChestReady(), true);
  const result = claimDailyChest();
  assert.equal(result.sticker.id, stickerCatalog[0].id);
  assert.deepEqual(getState().stickers, [stickerCatalog[0].id]);
  assert.equal(isDailyChestReady(), false);
  assert.equal(claimDailyChest(), false);
});

test('spin can be used once and sticker or freeze prizes reach the store', () => {
  const freezes = getState().streakFreezes;
  assert.equal(markSpinUsed(spinPrizes.find(({ kind }) => kind === 'freeze')), true);
  assert.equal(getState().streakFreezes, freezes + 1);
  assert.equal(markSpinUsed(spinPrizes[0]), false);
  resetStudentStore();
  assert.equal(markSpinUsed(spinPrizes.find(({ kind }) => kind === 'sticker')), true);
  assert.deepEqual(getState().stickers, [stickerCatalog[0].id]);
});

test('achievements report earned and upcoming badges with progress', () => {
  const list = achievements(getState());
  assert.equal(new Set(list.map(({ id }) => id)).size, list.length);
  for (const badge of list) assert.equal(badge.earned, badge.current >= badge.target);
  assert.equal(list.find(({ id }) => id === 'on-fire').earned, true);
  assert.equal(list.find(({ id }) => id === 'treasure-hunter').earned, false);
});

test('profile milestones point at the next level, streak goal and chapter trophy', () => {
  const items = nextMilestones(getState());
  assert.ok(items.length >= 3);
  assert.match(items[0].title, /Reach Level/);
  assert.ok(items.some(({ title }) => title === '14-day streak'));
  assert.ok(items.some(({ title }) => / trophy$/.test(title)));
  for (const { percent } of items) assert.ok(percent >= 0 && percent <= 100);
});

test('spin prize selection follows weights and always returns a segment', () => {
  assert.equal(pickSpinPrize(() => 0).index, 0);
  assert.equal(pickSpinPrize(() => 0.9999).index, spinPrizes.length - 1);
  const { prize, index } = pickSpinPrize(() => 0.31);
  assert.equal(spinPrizes[index], prize);
});

test('leaderboard standings sort by score and filter friends', () => {
  const me = { id: 'me', name: 'You', avatar: '🙂', weekly: 999, total: 1 };
  const league = standings('league', me);
  assert.equal(league[0].me, true);
  assert.equal(league.length, leaguePlayers.length + 1);
  const friends = standings('friends', me);
  assert.ok(friends.every((row) => row.me || row.friend));
  const all = standings('all', me);
  assert.equal(all.at(-1).me, true);
});

test('shop totals handle deals, diamonds and delivery fees', () => {
  const deal = shopProducts.find(({ id }) => id === DEAL_ID);
  assert.ok(priceOf(deal).rupees < deal.rupees);
  assert.equal(diamondPrice(40) % 5, 0);
  const cheap = cartTotals({ ers: 1 }, 'rupees');
  assert.ok(cheap.rupees < FREE_DELIVERY_FROM);
  assert.ok(cheap.delivery > 0);
  assert.equal(cartTotals({ ers: 1 }, 'diamonds').delivery, 0);
  const big = cartTotals({ bgs: 1 }, 'rupees');
  assert.equal(big.delivery, 0);
  assert.equal(cartTotals({}, 'rupees').items, 0);
});

test('cognitive search matches game names and categories', () => {
  assert.equal(searchGames('').length, 0);
  assert.ok(searchGames('memory').every(({ category, game }) => `${category.name} ${game.name} ${game.description}`.toLowerCase().includes('memory')));
  // The prototype marks every catalogue game as coming soon; Memory sequence, Adaptive Training, Addition, Mindfulness,
  // Schulte Table, the six Pranayama breathing exercises and the games on the shared page are now playable.
  const playable = new Set(['Memory sequence', 'Adaptive Training', 'Addition', 'Mindfulness', 'Schulte Table', 'Belly Bee Breathing', 'Box Breathing',
    '4-7-8 Breathing', 'Deep Breathing', 'Pursed-Lip Breathing', 'Gentle Rhythm Breathing',
    'Nonogram', 'Pattern Rep', 'Sudoku', '2048', 'Tic Tac Toe', 'Chess', 'Tower of Hanoi', 'Sliding Puzzle', 'Arrow Swipe',
    'Tower Blocks', 'Whack-a-Mole', 'Find matching emoji', 'Number sequence recall', 'I went to the market', 'Trivia quiz',
    'Pair of cards', 'Alphabet pair matching', 'Coloured words', 'Memorise Emoji', 'Spot the Difference', 'Find the New Emoji',
    'Jigsaw Puzzle', 'Memorize pictures', 'Cube Challenge', 'Tetris']);
  assert.ok(cognitiveCategories.every(({ games }) => games.every((game) => game.status === (playable.has(game.name) ? 'playable' : 'coming-soon'))));
});

test('progress totals and subscription prices are consistent', () => {
  const totals = studentTotals(getState());
  assert.equal(totals.totalSteps, totals.chapters * JOURNEY_STEPS);
  assert.ok(totals.steps > 0);
  assert.equal(monthlyPrice('free', 'yearly'), 0);
  assert.ok(monthlyPrice('plus', 'yearly') < monthlyPrice('plus', 'monthly'));
});
