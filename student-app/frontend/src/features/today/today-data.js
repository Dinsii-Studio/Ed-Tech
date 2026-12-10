export const studentMock = {
  name: 'Aarav',
  classLabel: 'Class 6',
  avatar: '🧑🏽‍🚀',
  xp: 1860,
  diamonds: 245,
  streak: 7,
};

export const todayMock = {
  xpEarned: 55,
  xpTarget: 100,
};

/**
 * Sticker album (mock catalog). Stickers are won from the daily spin and the
 * Treasure Room chest; the collected ids live in the student store.
 */
export const stickerCatalog = [
  { id: 'rocket', icon: '🚀', name: 'Rocket Start' },
  { id: 'owl', icon: '🦉', name: 'Wise Owl' },
  { id: 'rainbow', icon: '🌈', name: 'Rainbow Brain' },
  { id: 'dino', icon: '🦖', name: 'Dino Power' },
  { id: 'star', icon: '🌟', name: 'Super Star' },
  { id: 'planet', icon: '🪐', name: 'Planet Explorer' },
  { id: 'unicorn', icon: '🦄', name: 'Magic Thinker' },
  { id: 'trophy', icon: '🏆', name: 'Champion' },
  { id: 'robot', icon: '🤖', name: 'Robo Coder' },
  { id: 'volcano', icon: '🌋', name: 'Science Blast' },
  { id: 'book', icon: '📚', name: 'Bookworm' },
  { id: 'crown', icon: '👑', name: 'Royal Learner' },
];

/** The next sticker to award: the first catalog sticker not yet collected. */
export function nextSticker(collected = []) {
  return stickerCatalog.find(({ id }) => !collected.includes(id)) ?? null;
}

/** Daily spin wheel segments. `weight` sets how often a segment wins. */
export const spinPrizes = [
  { id: 'xp15', icon: '⚡', label: '+15 XP', kind: 'xp', xp: 15, diamonds: 0, weight: 30, color: '#2bb8ff' },
  { id: 'gem15', icon: '💎', label: '+15 💎', kind: 'gems', xp: 0, diamonds: 15, weight: 20, color: '#1e88ff' },
  { id: 'xp30', icon: '⭐', label: '+30 XP', kind: 'xp', xp: 30, diamonds: 0, weight: 15, color: '#00c58a' },
  { id: 'sticker', icon: '🧩', label: 'Sticker!', kind: 'sticker', xp: 5, diamonds: 0, weight: 15, color: '#ff7b00' },
  { id: 'gem30', icon: '💎', label: '+30 💎', kind: 'gems', xp: 0, diamonds: 30, weight: 10, color: '#f52d45' },
  { id: 'freeze', icon: '🧊', label: 'Streak freeze', kind: 'freeze', xp: 0, diamonds: 0, weight: 10, color: '#00b2ea' },
];

export function pickSpinPrize(random = Math.random) {
  const total = spinPrizes.reduce((sum, prize) => sum + prize.weight, 0);
  let roll = random() * total;
  for (const [index, prize] of spinPrizes.entries()) {
    roll -= prize.weight;
    if (roll < 0) return { prize, index };
  }
  return { prize: spinPrizes.at(-1), index: spinPrizes.length - 1 };
}

export const DAILY_CHEST_REWARD = { xp: 40, diamonds: 20 };

/**
 * Today's learning mission (mock). Five short activities done in order; each
 * pays XP once a day. Questions come from the current chapter (see
 * shared/state/student-store.js) or the brain-gym pool below.
 */
export const todayActivities = [
  { id: 'warm', icon: '🧠', title: 'Memory warm-up', skill: 'Recall', minutes: 4, xp: 15, color: '#2bb8ff', why: 'Wake up your brain by recalling your last chapter.' },
  { id: 'learn', icon: '📘', title: 'Learn a new idea', skill: 'Concept', minutes: 10, xp: 20, color: '#1e88ff', why: 'Bite-size idea cards from your current chapter.' },
  { id: 'practice', icon: '🧩', title: 'Apply it: practice', skill: 'Problem solving', minutes: 8, xp: 25, color: '#00c58a', why: 'Use what you just learned on real problems.' },
  { id: 'gym', icon: '⚡', title: 'Brain gym', skill: 'Attention · speed', minutes: 6, xp: 25, color: '#ff7b00', why: 'Sharpen the thinking skills that help in every subject.' },
  { id: 'check', icon: '📝', title: 'Daily check-in', skill: 'Reflection', minutes: 7, xp: 30, color: '#f52d45', why: 'Show what you know and finish today’s mission.' },
];

export const MISSION_MINUTES = todayActivities.reduce((sum, { minutes }) => sum + minutes, 0);

export const brainGymQuestions = [
  { prompt: 'What comes next? 2, 4, 8, 16, …', answer: '32', options: ['32', '24', '20'] },
  { prompt: 'Which is heavier: 1 kg of cotton or 1 kg of iron?', answer: 'Same weight', options: ['Same weight', 'Iron', 'Cotton'] },
  { prompt: 'What is 7 + 7 × 2?', answer: '21', options: ['21', '28', '16'] },
  { prompt: 'Which month has 28 days?', answer: 'All of them', options: ['All of them', 'Only February', 'None'] },
];

/** Daily brain teaser pool (mock). The first correct answer each day pays TEASER_REWARD. */
export const brainTeasers = [
  { id: 'doubling', prompt: 'What comes next? 3, 6, 12, 24, …', answers: ['30', '36', '48', '42'], correctAnswer: '48', explanation: 'Each number doubles, so 24 × 2 = 48.' },
  { id: 'triangles', prompt: 'How many sides do 3 triangles have altogether?', answers: ['6', '9', '12', '8'], correctAnswer: '9', explanation: 'A triangle has 3 sides, so 3 × 3 = 9.' },
  { id: 'half', prompt: 'Which fraction is equal to one half?', answers: ['2/3', '3/6', '4/6', '2/5'], correctAnswer: '3/6', explanation: 'Divide the top and bottom of 3/6 by 3 to get 1/2.' },
  { id: 'clock', prompt: 'I have hands but cannot clap. What am I?', answers: ['A clock', 'A glove', 'A tree', 'A robot'], correctAnswer: 'A clock', explanation: 'A clock has an hour hand and a minute hand.' },
  { id: 'order', prompt: 'What is 9 × 6 − 4?', answers: ['50', '54', '48', '30'], correctAnswer: '50', explanation: 'Multiply first: 54, then subtract 4 to get 50.' },
];

export const TEASER_REWARD = { xp: 10, diamonds: 5 };

/** A teaser different from `excludeId` (when there is more than one). */
export function pickBrainTeaser(excludeId = null, random = Math.random) {
  const choices = brainTeasers.filter(({ id }) => id !== excludeId);
  return choices[Math.floor(random() * choices.length)] ?? brainTeasers[0];
}
