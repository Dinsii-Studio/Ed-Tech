import { journeySubjects } from '../learn/journey-data.js';
import {
  JOURNEY_STEPS,
  bindToNode,
  getState,
  levelFor,
  levelProgress,
  setSubject,
  subjectPercent,
  XP_PER_LEVEL,
} from '../../shared/state/student-store.js';
import { button, el, progressBar, sfx } from '../../shared/components/ui.js';

const WEEK_HISTORY = [95, 140, 60, 180, 110, 75];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function studentTotals(state) {
  let steps = 0;
  let mastered = 0;
  for (const subject of journeySubjects) {
    for (const count of state.journey[subject.id]) {
      steps += count;
      if (count >= JOURNEY_STEPS) mastered += 1;
    }
  }
  const chapters = journeySubjects.reduce((sum, subject) => sum + subject.chapters.length, 0);
  return { steps, mastered, chapters, totalSteps: chapters * JOURNEY_STEPS };
}

/**
 * Badges & achievements, shared by Progress (Stats tab) and Profile.
 * `current`/`target` let pages show how close a locked badge is.
 */
export function achievements(state) {
  const totals = studentTotals(state);
  return [
    { id: 'first-steps', icon: '👣', name: 'First Steps', hint: 'Finish 1 learning step', current: totals.steps, target: 1 },
    { id: 'on-fire', icon: '🔥', name: 'On Fire', hint: 'Keep a 7-day streak', current: state.streak, target: 7 },
    { id: 'gem-collector', icon: '💎', name: 'Gem Collector', hint: 'Hold 200 diamonds', current: state.diamonds, target: 200 },
    { id: 'chapter-champion', icon: '🏆', name: 'Chapter Champion', hint: 'Master 1 chapter', current: totals.mastered, target: 1 },
    { id: 'treasure-hunter', icon: '🗝️', name: 'Treasure Hunter', hint: 'Open a Treasure Room chest', current: state.dailyChestClaimed ? 1 : 0, target: 1 },
    { id: 'level-5', icon: '⭐', name: 'Level 5', hint: 'Reach Level 5', current: levelFor(state.xp), target: 5 },
  ].map((badge) => ({ ...badge, earned: badge.current >= badge.target }));
}

export function brainSkills(state) {
  const { steps } = studentTotals(state);
  const clamp = (value) => Math.max(15, Math.min(98, Math.round(value)));
  return [
    ['🧠', 'Memory', clamp(52 + state.streak * 2 + steps * 0.6), 'Revisit older chapters. Spaced review locks facts in.'],
    ['👀', 'Attention', clamp(58 + Math.min(state.xpToday, state.xpTarget) * 0.2), 'Read each question twice before you tap.'],
    ['🎯', 'Focus', clamp(55 + state.streak * 1.6), 'Try one 10-minute lesson with no app switching.'],
    ['🧩', 'Reasoning', clamp(50 + steps * 0.8), 'Say your answer out loud before choosing.'],
    ['🔢', 'Maths', clamp(40 + subjectPercent('maths') * 0.6), 'Do one Maths practice run today.'],
    ['📖', 'Language', clamp(40 + subjectPercent('english') * 0.6), 'Finish an English chapter step.'],
    ['⚡', 'Speed', clamp(60 + Math.min(state.xpToday, state.xpTarget) * 0.15), 'Quick-fire practice: answer in under 5 seconds.'],
  ];
}

function ring(percent, label, inner) {
  const wrap = el('div', 'ds-ring');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', label);
  wrap.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" class="ds-ring__bg"/><circle cx="50" cy="50" r="42" class="ds-ring__fg" pathLength="100" style="stroke-dasharray:${Math.round(percent)} 100"/></svg>`;
  const text = el('b', 'ds-ring__text', inner);
  wrap.append(text);
  return wrap;
}

function renderAcademic(state) {
  const totals = studentTotals(state);
  const overall = Math.round(totals.steps / totals.totalSteps * 100);
  const frag = document.createDocumentFragment();
  const summary = el('div', 'ds-card progress-summary');
  const text = el('div');
  text.append(el('h2', '', 'Overall progress'), el('p', 'ds-muted', `${totals.steps} of ${totals.totalSteps} steps done · ${totals.mastered} of ${totals.chapters} chapters mastered`));
  summary.append(ring(overall, `Overall progress ${overall}%`, `${overall}%`), text);
  frag.append(summary);

  for (const subject of journeySubjects) {
    const percent = subjectPercent(subject.id);
    const card = el('details', 'ds-card progress-subject');
    card.style.setProperty('--accent', subject.color);
    if (subject.id === state.subjectId) card.open = true;
    const summaryRow = el('summary');
    const name = el('span', 'progress-subject__name');
    const done = state.journey[subject.id].filter((count) => count >= JOURNEY_STEPS).length;
    name.append(el('b', '', subject.name), el('small', '', `${done}/${subject.chapters.length} chapters mastered`), progressBar(percent, `${subject.name} progress`));
    summaryRow.append(el('span', 'progress-subject__emoji', subject.emoji), name, el('b', 'progress-subject__pc', `${percent}%`));
    const chapters = el('ul', 'progress-chapters');
    subject.chapters.forEach((chapter, index) => {
      const count = state.journey[subject.id][index];
      const item = el('li', count >= JOURNEY_STEPS ? 'is-done' : '');
      item.append(el('span', '', chapter.emoji), el('b', '', chapter.name), progressBar(count / JOURNEY_STEPS * 100, `${chapter.name} progress`, 'ds-bar--thin'), el('em', '', count >= JOURNEY_STEPS ? '✓' : `${count}/${JOURNEY_STEPS}`));
      chapters.append(item);
    });
    const go = button(percent ? `CONTINUE ${subject.name.toUpperCase()}` : `START ${subject.name.toUpperCase()}`, 'ds-btn ds-btn--small', () => {
      if (getState().subjectId !== subject.id) setSubject(subject.id);
      sfx('right');
      window.location.hash = '#/student/learn';
    });
    card.append(summaryRow, chapters, go);
    frag.append(card);
  }
  return frag;
}

function renderBrain(state) {
  const skills = brainSkills(state);
  const average = Math.round(skills.reduce((sum, skill) => sum + skill[2], 0) / skills.length);
  const frag = document.createDocumentFragment();
  const summary = el('div', 'ds-card progress-summary');
  const text = el('div');
  text.append(el('h2', '', average < 60 ? 'Growing 🌱' : average < 75 ? 'Sharp thinker 🧠' : 'Genius mode 🚀'), el('p', 'ds-muted', 'Fun estimates from your activities, streak and lessons. A learning guide, not a clinical test.'));
  summary.append(ring(average, `Brain score ${average}`, String(average)), text);
  const list = el('div', 'ds-card progress-skills');
  list.append(el('h2', '', '🏋️ Your skills'));
  for (const [icon, name, value, tip] of skills) {
    const row = el('details', 'progress-skill');
    const head = el('summary');
    head.append(el('span', '', icon), el('b', '', name), progressBar(value, `${name} ${value} out of 100`), el('em', '', String(value)));
    row.append(head, el('p', 'ds-muted', `💡 ${tip}`));
    list.append(row);
  }
  frag.append(summary, list);
  return frag;
}

function renderStats(state) {
  const totals = studentTotals(state);
  const frag = document.createDocumentFragment();
  const tiles = el('div', 'ds-tiles');
  for (const [icon, value, label] of [
    ['⚡', state.xp.toLocaleString('en-IN'), 'Total XP'],
    ['⭐', String(levelFor(state.xp)), 'Level'],
    ['🔥', `${state.streak} days`, 'Streak'],
    ['💎', state.diamonds.toLocaleString('en-IN'), 'Diamonds'],
    ['📚', String(totals.steps), 'Steps done'],
    ['🏆', String(totals.mastered), 'Chapters mastered'],
  ]) {
    const tile = el('div', 'ds-tile');
    tile.append(el('span', '', icon), el('b', '', value), el('small', '', label));
    tiles.append(tile);
  }

  const values = [...WEEK_HISTORY, state.xpToday];
  const max = Math.max(...values, state.xpTarget);
  const chart = el('div', 'ds-card progress-week');
  chart.append(el('h2', '', '📈 This week'), el('p', 'ds-muted', `${values.reduce((a, b) => a + b, 0)} XP · daily goal ${state.xpTarget} XP (dashed line)`));
  const bars = el('div', 'progress-bars');
  bars.style.setProperty('--goal', `${state.xpTarget / max * 100}%`);
  bars.setAttribute('role', 'img');
  bars.setAttribute('aria-label', `XP per day this week: ${values.join(', ')}`);
  const today = new Date().getDay();
  values.forEach((value, index) => {
    const day = (today - (6 - index) + 7) % 7;
    const bar = el('div', `progress-bars__day${index === 6 ? ' is-today' : ''}`);
    const fill = el('i');
    fill.style.height = `${Math.max(3, value / max * 78)}%`;
    bar.append(el('small', '', String(value)), fill, el('span', '', index === 6 ? 'Today' : DAY_NAMES[day]));
    bars.append(bar);
  });
  chart.append(bars);

  const badges = el('div', 'ds-card');
  badges.append(el('h2', '', '🏅 Badges'));
  const grid = el('div', 'progress-badges');
  for (const { icon, name, earned } of achievements(state)) {
    const badge = el('div', `progress-badge${earned ? ' is-on' : ''}`);
    badge.append(el('span', '', icon), el('b', '', name), el('small', '', earned ? 'Unlocked' : 'Locked'));
    grid.append(badge);
  }
  badges.append(grid);
  frag.append(tiles, chart, badges);
  return frag;
}

export function renderProgressPage() {
  const page = el('section', 'progress-page ds-page');
  page.setAttribute('aria-labelledby', 'progress-title');
  let tab = 'academic';

  const draw = () => {
    const state = getState();
    const level = levelFor(state.xp);
    const hero = el('div', 'ds-hero');
    const top = el('div', 'ds-hero__top');
    const text = el('div');
    const title = el('h1', '', `Level ${level}`);
    title.id = 'progress-title';
    text.append(el('small', 'ds-eyebrow', 'YOUR PROGRESS'), title, el('p', '', `${XP_PER_LEVEL - state.xp % XP_PER_LEVEL} XP to reach Level ${level + 1}`));
    top.append(ring(levelProgress(state.xp) * 100, `Level ${level} progress`, `Lv ${level}`), text);
    const chips = el('div', 'ds-hero__chips');
    for (const chip of [`🔥 ${state.streak} day streak`, `💎 ${state.diamonds.toLocaleString('en-IN')}`, `⚡ ${state.xp.toLocaleString('en-IN')} XP`]) chips.append(el('span', '', chip));
    const goal = el('div', 'ds-hero__goal');
    goal.append(el('span', '', 'Daily goal'), progressBar(Math.min(100, state.xpToday / state.xpTarget * 100), 'Daily XP goal', 'ds-bar--light'), el('b', '', `${state.xpToday}/${state.xpTarget} XP`));
    hero.append(top, chips, goal);

    const tabs = el('div', 'ds-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Progress sections');
    for (const [id, label] of [['academic', 'Academic'], ['brain', 'Brain'], ['stats', 'Stats']]) {
      const item = button(label, '', () => { if (tab !== id) { tab = id; sfx('tap'); draw(); } });
      item.setAttribute('aria-pressed', String(id === tab));
      tabs.append(item);
    }
    const body = el('div', 'progress-body');
    body.append(tab === 'academic' ? renderAcademic(state) : tab === 'brain' ? renderBrain(state) : renderStats(state));
    page.replaceChildren(hero, tabs, body, el('p', 'ds-note', 'Daily history before today is sample data. Today’s numbers update live as you learn in this demo.'));
  };
  draw();
  bindToNode(page, (state, change) => { if (change.type !== 'settings') draw(); });
  return page;
}
