import { GAME_REWARD, cognitiveCategories, searchGames } from './cognitive-data.js';
import { addRewards } from '../../shared/state/student-store.js';
import { runQuickQuiz } from '../../shared/components/quick-quiz.js';
import { button, celebrate, el, openSheet, sfx, toast } from '../../shared/components/ui.js';

const played = new Set();
const reminders = new Set();

function openGame(game, category) {
  if (game.questions) {
    runQuickQuiz({
      title: `${game.icon} ${game.name}`,
      eyebrow: category.name.toUpperCase(),
      questions: game.questions,
      rewardText: played.has(game.id) ? 'Replay: great practice!' : `+${GAME_REWARD.xp} XP · 💎 ${GAME_REWARD.diamonds} for your first run`,
      onComplete(result) {
        if (!result || played.has(game.id)) return;
        played.add(game.id);
        celebrate(result.anchor, GAME_REWARD, addRewards({ ...GAME_REWARD, reason: `game-${game.id}` }));
      },
    });
    return;
  }
  openSheet({
    title: `${game.icon} ${game.name}`,
    render(body, close) {
      const art = el('div', 'cog-sheet-art', game.icon);
      art.style.setProperty('--a', category.colors[0]);
      art.style.setProperty('--b', category.colors[1]);
      const remind = button('', 'ds-btn', () => {
        if (reminders.has(game.id)) reminders.delete(game.id);
        else reminders.add(game.id);
        sfx('coin');
        sync();
      });
      const sync = () => {
        remind.textContent = reminders.has(game.id) ? '🔔 We’ll remind you!' : '🔔 Remind me when it’s ready';
        remind.classList.toggle('ds-btn--gold', reminders.has(game.id));
      };
      sync();
      body.append(
        art,
        el('span', 'ds-tag', `${category.icon} ${category.name}`),
        el('p', '', game.description),
        el('p', 'ds-note', '🚧 Coming soon! This game is still being built.'),
        remind,
        button('Got it', 'ds-btn ds-btn--ghost', close),
      );
    },
  });
}

function tile(game, category, index) {
  const item = button('', 'cog-tile', () => { sfx('tap'); openGame(game, category); });
  item.style.setProperty('--i', String(index));
  item.setAttribute('aria-label', `${game.name}${game.questions ? '' : ', coming soon'}`);
  item.append(el('span', 'cog-tile__art', game.icon), el('b', '', game.name));
  item.append(el('i', game.questions ? 'cog-tile__tag is-play' : 'cog-tile__tag', game.questions ? 'PLAY' : 'SOON'));
  return item;
}

export function renderCognitivePage() {
  const page = el('section', 'cog-page ds-page');
  page.setAttribute('aria-labelledby', 'cog-title');
  const total = cognitiveCategories.reduce((sum, category) => sum + category.games.length, 0);
  const playable = cognitiveCategories.reduce((sum, category) => sum + category.games.filter((game) => game.questions).length, 0);

  const hero = el('div', 'cog-hero');
  const mascot = button('🧠', 'cog-hero__mascot', () => {
    mascot.classList.remove('is-hopping');
    void mascot.offsetWidth;
    mascot.classList.add('is-hopping');
    sfx('coin');
    toast(['Brain power! 💪', 'Let’s train! 🎉', 'Hmm… which game first? 🤔', 'You’re doing great! 🌟'][Math.floor(Math.random() * 4)]);
  });
  mascot.setAttribute('aria-label', 'Tap the brain');
  const text = el('div');
  const title = el('h1', '', 'Cognitive Games!');
  title.id = 'cog-title';
  text.append(title, el('p', '', 'Train your brain every day! 🧠✨'));
  const top = el('div', 'cog-hero__top');
  top.append(mascot, text);
  const chips = el('div', 'ds-hero__chips');
  for (const chip of [`🗂️ ${cognitiveCategories.length} categories`, `🎮 ${total} games`, `▶ ${playable} playable now`]) chips.append(el('span', '', chip));

  const search = el('input', 'ds-input');
  search.type = 'search';
  search.placeholder = 'Search games… try “memory” or “maths”';
  search.setAttribute('aria-label', 'Search games');
  hero.append(top, chips, search);

  const results = el('div', 'cog-results');
  results.setAttribute('aria-live', 'polite');
  const jump = el('nav', 'ds-chips');
  jump.setAttribute('aria-label', 'Jump to a category');
  const sections = el('div', 'cog-sections');

  cognitiveCategories.forEach((category, categoryIndex) => {
    const section = el('section', 'cog-category');
    section.id = `cog-category-${categoryIndex}`;
    section.style.setProperty('--a', category.colors[0]);
    section.style.setProperty('--b', category.colors[1]);
    section.append(el('h2', '', `${category.icon} ${category.name}`), el('span', 'cog-category__count', `${category.games.length} games`));
    const row = el('div', 'cog-row');
    category.games.forEach((game, index) => row.append(tile(game, category, index)));
    section.append(row);
    sections.append(section);
    const chip = button(`${category.icon} ${category.name}`, 'ds-chip', () => {
      sfx('tap');
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    jump.append(chip);
  });

  const runSearch = () => {
    const found = searchGames(search.value);
    const active = search.value.trim().length > 0;
    sections.hidden = active;
    jump.hidden = active;
    results.replaceChildren();
    if (!active) return;
    if (!found.length) {
      results.append(el('p', 'ds-empty', `🙈 No games found for “${search.value.trim()}”. Try another word!`));
      return;
    }
    results.append(el('p', 'ds-muted', `${found.length} result${found.length === 1 ? '' : 's'}`));
    const grid = el('div', 'cog-row cog-row--wrap');
    found.forEach(({ game, category }, index) => grid.append(tile(game, category, index)));
    results.append(grid);
  };
  search.addEventListener('input', runSearch);
  search.addEventListener('keydown', (event) => { if (event.key === 'Escape') { search.value = ''; runSearch(); } });

  page.append(hero, jump, results, sections, el('p', 'ds-note', 'Playable games use sample questions. Game rewards are simulated and count once per game in this session.'));
  return page;
}
