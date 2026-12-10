/**
 * Mock learning-journey data for the gamified Learn trail.
 * Sample content only, pending academic review. Not served by the API.
 */

export const journeySteps = [
  { id: 'lesson', label: 'Concept', icon: '📖', minutes: 5, xp: 20, diamonds: 2, blurb: 'Learn the big idea step by step, with fun examples.' },
  { id: 'video', label: 'Video', icon: '🎬', minutes: 3, xp: 15, diamonds: 2, blurb: 'A short animated explainer. Pause and replay any time.' },
  { id: 'practice', label: 'Practice', icon: '🏋️', minutes: 6, xp: 25, diamonds: 3, blurb: 'Solve quick questions. Mistakes help you learn!' },
  { id: 'chest', label: 'Chest', icon: '🎁', minutes: 1, xp: 30, diamonds: 10, blurb: 'Tap the treasure chest to open your reward.' },
  { id: 'test', label: 'Chapter test', icon: '🏆', minutes: 10, xp: 50, diamonds: 15, blurb: 'Show what you know and earn your trophy.' },
];

const chapter = (name, emoji, color, tip, questions) => ({ name, emoji, color, tip, questions });
const q = (prompt, answer, ...wrong) => ({ prompt, answer, options: [answer, ...wrong] });

export const journeySubjects = [
  {
    id: 'maths',
    name: 'Maths',
    emoji: '🧮',
    color: '#8a3ffc',
    startStep: 2,
    chapters: [
      chapter('Number Sense', '🍬', '#ff3d9a', 'Place value is the secret code of big numbers!', [
        q('What is the value of the digit 7 in 4,730?', '700', '70', '7'),
        q('Round 46 to the nearest ten.', '50', '40', '46'),
      ]),
      chapter('Fractions', '🍕', '#8a3ffc', 'Same bottom number? Just add the tops!', [
        q('1/4 + 2/4 = ?', '3/4', '3/8', '2/4'),
        q('Which fraction is the biggest?', '1/2', '1/3', '1/4'),
      ]),
      chapter('Decimals', '🌴', '#00c58a', 'Line up the decimal points before you add!', [
        q('0.5 + 0.25 = ?', '0.75', '0.30', '0.525'),
        q('Which number is the smallest?', '0.03', '0.3', '0.33'),
      ]),
      chapter('Percentages', '🏖️', '#ff7b00', 'Percent means “out of 100”.', [
        q('What is 50% of 80?', '40', '50', '30'),
        q('What is 25% of 200?', '50', '25', '100'),
      ]),
      chapter('Algebra Basics', '🔮', '#4f5bff', 'x is a mystery number. Be a detective!', [
        q('x + 3 = 10. What is x?', '7', '13', '3'),
        q('2y = 12. What is y?', '6', '10', '24'),
      ]),
      chapter('Geometry', '📐', '#ffaa00', 'A triangle’s angles always add up to 180°.', [
        q('The angles of a triangle add up to…', '180°', '90°', '360°'),
        q('How many sides does a hexagon have?', '6', '5', '8'),
      ]),
    ],
  },
  {
    id: 'science',
    name: 'Science',
    emoji: '🔬',
    color: '#1e88ff',
    startStep: 0,
    chapters: [
      chapter('Living World', '🌱', '#2eb85c', 'Plants make their own food using sunlight!', [
        q('Which of these is a living thing?', 'A tree', 'A rock', 'A cloud'),
        q('Plants make food using…', 'sunlight', 'moonlight', 'sand'),
      ]),
      chapter('Matter & States', '🧊', '#19a5e0', 'Solid, liquid, gas: the three states of matter!', [
        q('Ice melting is a change from…', 'solid to liquid', 'gas to solid', 'liquid to gas'),
        q('Steam is water in the form of a…', 'gas', 'solid', 'powder'),
      ]),
      chapter('Forces', '🧲', '#8a3ffc', 'A push or a pull is a force.', [
        q('Which force pulls things to the ground?', 'Gravity', 'Friction', 'Sound'),
        q('A magnet attracts…', 'iron', 'wood', 'paper'),
      ]),
      chapter('Light & Shadows', '💡', '#ffaa00', 'Shadows form when light is blocked.', [
        q('What forms when light is blocked?', 'A shadow', 'A sound', 'A magnet'),
        q('Which is a source of light?', 'The Sun', 'The Moon', 'A mirror'),
      ]),
      chapter('Electricity', '🔋', '#f52d45', 'A circuit must be a closed loop.', [
        q('Which material conducts electricity?', 'Copper', 'Rubber', 'Wood'),
        q('A complete path for current is a…', 'circuit', 'shadow', 'lens'),
      ]),
    ],
  },
  {
    id: 'english',
    name: 'English',
    emoji: '📚',
    color: '#ff4d6d',
    startStep: 0,
    chapters: [
      chapter('Nouns', '📘', '#ff4d6d', 'A noun names a person, place or thing.', [
        q('Which word is a noun?', 'Dog', 'Run', 'Quickly'),
        q('Which is a proper noun?', 'London', 'city', 'river'),
      ]),
      chapter('Verbs', '🏃', '#8a3ffc', 'A verb is an action word.', [
        q('Which word is a verb?', 'Jump', 'Table', 'Blue'),
        q('In “birds fly”, the verb is…', 'fly', 'birds', 'in'),
      ]),
      chapter('Adjectives', '🌈', '#00c58a', 'Adjectives describe nouns.', [
        q('Which word is an adjective?', 'Tall', 'Walk', 'Under'),
        q('In “the red balloon”, the adjective is…', 'red', 'the', 'balloon'),
      ]),
      chapter('Tenses', '⏳', '#1e88ff', 'Past, present, future: when did it happen?', [
        q('Past tense of “walk”?', 'walked', 'walking', 'will walk'),
        q('“I will eat” is which tense?', 'future', 'past', 'present'),
      ]),
      chapter('Punctuation', '❓', '#ff7b00', 'A question ends with a question mark.', [
        q('Which mark ends a question?', '?', '.', ','),
        q('Which mark shows excitement?', '!', ',', ';'),
      ]),
    ],
  },
  {
    id: 'geography',
    name: 'Geography',
    emoji: '🌍',
    color: '#00b2ea',
    startStep: 0,
    chapters: [
      chapter('Our Earth', '🌏', '#00b2ea', 'Earth is the third planet from the Sun.', [
        q('Which planet do we live on?', 'Earth', 'Mars', 'Venus'),
        q('Earth goes around the Sun in about…', '365 days', '24 hours', '30 days'),
      ]),
      chapter('Maps & Directions', '🧭', '#ffaa00', 'Never Eat Soggy Waffles: N, E, S, W!', [
        q('The Sun rises in the…', 'East', 'West', 'North'),
        q('A drawing of a place from above is a…', 'map', 'graph', 'poem'),
      ]),
      chapter('Water Cycle', '🌊', '#1e88ff', 'Water evaporates, condenses, then falls as rain.', [
        q('Water turning into vapour is…', 'evaporation', 'freezing', 'melting'),
        q('Rain falls from…', 'clouds', 'rocks', 'mirrors'),
      ]),
      chapter('Weather & Climate', '⛅', '#8a3ffc', 'Weather changes daily; climate is the long-term pattern.', [
        q('A tool that measures temperature is a…', 'thermometer', 'compass', 'ruler'),
        q('Monsoon brings lots of…', 'rain', 'snow', 'sand'),
      ]),
    ],
  },
];

/** Returns the steps and per-step state for one chapter. */
export function chapterSteps(completedSteps) {
  return journeySteps.map((step, index) => ({
    ...step,
    index,
    status: index < completedSteps ? 'done' : index === completedSteps ? 'current' : 'locked',
  }));
}
