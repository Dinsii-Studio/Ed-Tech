/**
 * Cognitive game catalog (mock). Games with `questions` are playable demos;
 * the rest show a "coming soon" sheet.
 */
const g = (name, icon, description, questions) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, icon, description, questions });
const q = (prompt, answer, ...wrong) => ({ prompt, answer, options: [answer, ...wrong] });

export const cognitiveCategories = [
  {
    name: 'Memory', icon: '🧠', colors: ['#86e07a', '#2fa84f'],
    games: [
      g('Number recall', '🔢', 'See a number, then pick it from memory.', [
        q('Remember: 4 7 2 9. Which number did you see?', '4729', '4792', '7429'),
        q('Remember: 8 1 6 3. Which number did you see?', '8163', '8136', '1863'),
        q('Remember: 5 5 0 2. Which number did you see?', '5502', '5520', '5052'),
      ]),
      g('Pair of cards', '🃏', 'Flip cards and find the matching pairs.'),
      g('I went to the market', '🛒', 'Remember a growing shopping list.'),
    ],
  },
  {
    name: 'Attention', icon: '🎯', colors: ['#ff7aa8', '#e0285f'],
    games: [
      g('Odd one out', '👀', 'Spot the item that doesn’t belong.', [
        q('Odd one out: 🍎 🍎 🍏 🍎', '🍏', '🍎'),
        q('Odd one out: cat, dog, rose, cow', 'rose', 'cat', 'cow'),
        q('Odd one out: 2, 4, 7, 8', '7', '2', '8'),
      ]),
      g('Schulte table', '🔠', 'Find the numbers in order, as fast as you can.'),
      g('Coloured words', '🌈', 'Name the colour of the ink, not the word!'),
    ],
  },
  {
    name: 'Reasoning', icon: '🧩', colors: ['#2dd4bf', '#0f8f80'],
    games: [
      g('Pattern finder', '🔷', 'What comes next in the pattern?', [
        q('What comes next? 3, 6, 9, 12, …', '15', '14', '16'),
        q('What comes next? 1, 4, 9, 16, …', '25', '20', '24'),
        q('What comes next? ▲ ● ▲ ● …', '▲', '●', '■'),
      ]),
      g('Sudoku', '🔢', 'Fill the grid so no number repeats.'),
      g('Tower of Hanoi', '🗼', 'Move the tower one disc at a time.'),
    ],
  },
  {
    name: 'Math games', icon: '➕', colors: ['#ffb84a', '#ef7a12'],
    games: [
      g('Quick maths sprint', '⚡', 'Answer three sums as fast as you can.', [
        q('12 × 3 = ?', '36', '33', '39'),
        q('81 ÷ 9 = ?', '9', '8', '7'),
        q('45 + 38 = ?', '83', '73', '85'),
      ]),
      g('Fraction pizza', '🍕', 'Build fractions with pizza slices.'),
      g('Times-table race', '🏁', 'Race through your times tables.'),
    ],
  },
  {
    name: 'Mindfulness', icon: '🧘', colors: ['#b58bff', '#7046d8'],
    games: [
      g('Box breathing', '🟦', 'In, hold, out, hold. Four counts each.'),
      g('Calm sounds', '🎧', 'Rain, ocean and forest sounds to relax.'),
      g('Body scan', '🔍', 'Notice how each part of your body feels.'),
    ],
  },
];

export const GAME_REWARD = { xp: 20, diamonds: 4 };

export function searchGames(query, categories = cognitiveCategories) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const results = [];
  for (const category of categories) {
    for (const game of category.games) {
      const haystack = `${game.name} ${game.description} ${category.name}`.toLowerCase();
      if (words.every((word) => haystack.includes(word))) results.push({ category, game });
    }
  }
  return results;
}
