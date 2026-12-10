import {
  brainGymQuestions,
  brainTeasers,
  DAILY_CHEST_REWARD,
  getRandomBrainTeaser,
  todayActivities,
  todayProgress,
} from './today-data.js';
import { openSpinWheel, renderWheel } from './spin-wheel.js';
import {
  addRewards,
  bindToNode,
  claimDailyChest,
  completeMissionActivity,
  getState,
  getSubject,
  levelFor,
} from '../../shared/state/student-store.js';
import { runQuickQuiz } from '../../shared/components/quick-quiz.js';
import { button, celebrate, confetti, el, progressBar, sfx, toast } from '../../shared/components/ui.js';

const TEASER_REWARD = { xp: 10, diamonds: 5 };
const teaserState = todayProgress;

function link(label, href, className) {
  const node = el('a', className, label);
  node.href = href;
  return node;
}

function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return ['☀️', 'GOOD MORNING'];
  if (hour < 17) return ['🌤️', 'GOOD AFTERNOON'];
  if (hour < 21) return ['🌆', 'GOOD EVENING'];
  return ['🌙', 'A CALM NIGHT SESSION'];
}

function missionStatus() {
  const { missionDone } = getState();
  const nextIndex = todayActivities.findIndex(({ id }) => !missionDone.includes(id));
  return { done: missionDone.length, nextIndex, allDone: nextIndex < 0 };
}

function activityQuestions(activity) {
  const subject = getSubject();
  const { chapterIndex } = getState();
  const chapter = subject.chapters[chapterIndex];
  const previous = subject.chapters[Math.max(0, chapterIndex - 1)];
  switch (activity.id) {
    case 'warm': return previous.questions;
    case 'gym': return brainGymQuestions.slice(0, 3);
    case 'check': return [...chapter.questions.slice(0, 1), ...previous.questions.slice(0, 1), brainGymQuestions[3]];
    default: return chapter.questions;
  }
}

function startActivity(activity) {
  const status = missionStatus();
  const index = todayActivities.indexOf(activity);
  const replay = getState().missionDone.includes(activity.id);
  if (!replay && index !== status.nextIndex) {
    sfx('lock');
    toast(`🔒 Finish “${todayActivities[status.nextIndex].title}” first`);
    return;
  }
  runQuickQuiz({
    title: `${activity.icon} ${activity.title}`,
    eyebrow: activity.skill.toUpperCase(),
    questions: activityQuestions(activity),
    rewardText: replay ? 'Replay: great practice, no extra XP.' : `+${activity.xp} XP for finishing`,
    onComplete(result) {
      if (!result || replay) return;
      completeMissionActivity(activity.id);
      const rewards = { xp: activity.xp, diamonds: result.stars === 3 ? 3 : 0 };
      celebrate(result.anchor, rewards, addRewards({ ...rewards, reason: activity.id }));
      if (missionStatus().allDone) setTimeout(() => toast('🎁 Mission complete! Open your daily chest.'), 700);
    },
  });
}

/* ---------- welcome / hero card ---------- */
function renderWelcome() {
  const card = el('section', 'today-hero');
  card.setAttribute('aria-labelledby', 'today-greeting');

  const top = el('div', 'today-hero__top');
  const avatar = link('', '#/student/profile', 'today-avatar');
  avatar.setAttribute('aria-label', 'Open my profile');
  const identity = el('div', 'today-hero__identity');
  const [icon, hello] = greeting();
  const heading = el('h1', 'today-hero__name');
  heading.id = 'today-greeting';
  const chips = el('div', 'today-hero__chips');
  chips.append(el('span', 'today-chip', ''), link('👤 My profile ›', '#/student/profile', 'today-chip today-chip--link'));
  identity.append(el('p', 'ds-eyebrow', `${icon} ${hello}`), heading, chips);
  top.append(avatar, identity);

  const line = el('p', 'today-hero__line');
  const progressHead = el('div', 'today-hero__progress-head');
  progressHead.append(el('b', '', 'Daily learning progress'), el('span'));
  const segments = el('div', 'today-segments');
  segments.setAttribute('role', 'progressbar');
  segments.setAttribute('aria-label', 'Daily learning progress');
  segments.setAttribute('aria-valuemin', '0');
  segments.setAttribute('aria-valuemax', '100');

  const stats = el('div', 'today-hero__stats');
  const xpBox = el('div', 'today-stat');
  const xpTarget = progressBar(0, 'Today’s XP target', 'ds-bar--gold');
  xpBox.append(el('small', '', '⚡ TODAY’S XP TARGET'), el('b'), xpTarget);
  const streakBox = el('div', 'today-stat');
  streakBox.append(el('small', '', '🔥 WEEKLY STREAK'), el('b'), el('span', 'today-stat__sub'));
  stats.append(xpBox, streakBox);

  const week = el('div', 'today-week');
  week.setAttribute('aria-label', 'This week’s activity');
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  card.append(top, line, progressHead, segments, stats, week);

  const sync = (state) => {
    const status = missionStatus();
    const percent = Math.round(status.done / todayActivities.length * 100);
    avatar.textContent = state.avatar;
    heading.textContent = `Hi, ${state.name}! 👋`;
    chips.firstChild.textContent = `🎓 ${state.classLabel} · Lv ${levelFor(state.xp)}`;
    line.textContent = status.allDone
      ? 'Mission complete! Amazing work today 🎉'
      : status.done === 0
        ? 'Your 45-minute mission is ready. Start with a quick warm-up!'
        : `${status.done} of ${todayActivities.length} done. Keep the momentum going!`;
    progressHead.lastChild.textContent = `${percent}%`;
    segments.setAttribute('aria-valuenow', String(percent));
    segments.replaceChildren(...todayActivities.map((activity, index) => el(
      'i',
      state.missionDone.includes(activity.id) ? 'is-on' : index === status.nextIndex ? 'is-current' : '',
    )));
    xpBox.querySelector('b').textContent = `${state.xpToday} / ${state.xpTarget} XP`;
    xpTarget.firstChild.style.width = `${Math.min(100, state.xpToday / state.xpTarget * 100)}%`;
    xpTarget.setAttribute('aria-valuenow', String(Math.min(100, Math.round(state.xpToday / state.xpTarget * 100))));
    streakBox.querySelector('b').textContent = `${state.streak} days`;
    streakBox.querySelector('.today-stat__sub').textContent = status.done ? '✅ Safe for today' : '⏳ Finish 1 activity to keep it';
    week.replaceChildren(...days.map((day, index) => {
      const on = index < 6 || status.done > 0;
      const item = el('span', `today-week__day${on ? ' is-on' : ''}${index === 6 ? ' is-today' : ''}`);
      item.append(el('i', '', on ? '✓' : ''), el('small', '', index === 6 ? 'Today' : day));
      return item;
    }));
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

/* ---------- buddy ---------- */
function renderBuddy() {
  const card = el('section', 'today-card today-buddy');
  card.setAttribute('aria-label', 'Your learning buddy');
  const character = button('🦉', 'today-buddy__avatar', () => {
    message.textContent = nextLine();
    character.classList.remove('is-hopping');
    void character.offsetWidth;
    character.classList.add('is-hopping');
    sfx('coin');
  });
  character.setAttribute('aria-label', 'Tap your learning buddy for encouragement');
  const bubble = el('div', 'today-buddy__bubble');
  const message = el('p', '', '');
  message.setAttribute('aria-live', 'polite');
  bubble.append(el('small', 'ds-eyebrow', 'BRAINY · YOUR BUDDY'), message);
  let line = -1;
  const nextLine = () => {
    const { name } = getState();
    const status = missionStatus();
    const lines = status.allDone
      ? [`Mission complete! I’m so proud of you, ${name}! 🎉`, 'Open your chest, then try a bonus game! 🎁']
      : [
        `${status.done} down, ${todayActivities.length - status.done} to go. You’re on a roll 🔥`,
        `Little steps make big brain power, ${name}! 💪`,
        'Mistakes make your brain grow. Try again with confidence! 🌱',
        'Psst… a spin and a brain teaser are waiting below 👀',
      ];
    line = (line + 1) % lines.length;
    return lines[line];
  };
  message.textContent = nextLine();
  card.append(character, bubble);
  return card;
}

/* ---------- brain teaser ---------- */
function renderTeaser() {
  if (!teaserState.teaserId) teaserState.teaserId = getRandomBrainTeaser().id;
  const teaser = brainTeasers.find(({ id }) => id === teaserState.teaserId);
  const card = el('section', 'today-card today-teaser');
  card.setAttribute('aria-labelledby', 'today-teaser-title');
  const heading = el('h2', '', 'Give your brain a spark! 🧠');
  heading.id = 'today-teaser-title';
  const answers = el('div', 'today-teaser__answers');
  answers.setAttribute('role', 'group');
  answers.setAttribute('aria-label', 'Choose an answer');
  const feedback = el('p', 'today-teaser__feedback');
  feedback.setAttribute('aria-live', 'polite');

  for (const answer of teaser.answers) {
    const choice = button(answer, 'ds-option', () => {
      if (teaserState.teaserSolved) return;
      if (answer !== teaser.correctAnswer) {
        choice.classList.add('is-wrong');
        choice.disabled = true;
        feedback.className = 'today-teaser__feedback is-wrong';
        feedback.textContent = 'Not quite. Try another answer. You can do it! 💪';
        sfx('wrong');
        return;
      }
      teaserState.teaserSolved = true;
      choice.classList.add('is-correct');
      answers.querySelectorAll('button').forEach((node) => { node.disabled = true; });
      sfx('right');
      feedback.className = 'today-teaser__feedback is-correct';
      if (teaserState.rewardClaimed) {
        feedback.textContent = `Correct! ${teaser.explanation} Today’s teaser reward is already collected.`;
        return;
      }
      teaserState.rewardClaimed = true;
      feedback.textContent = `Brilliant! ${teaser.explanation} +${TEASER_REWARD.xp} XP and 💎 ${TEASER_REWARD.diamonds}`;
      celebrate(choice, TEASER_REWARD, addRewards({ ...TEASER_REWARD, reason: 'teaser' }));
    });
    if (teaserState.teaserSolved) {
      choice.disabled = true;
      if (answer === teaser.correctAnswer) choice.classList.add('is-correct');
    }
    answers.append(choice);
  }
  if (teaserState.teaserSolved) {
    feedback.className = 'today-teaser__feedback is-correct';
    feedback.textContent = `Solved! ${teaser.explanation}`;
  }
  const refresh = button('↻ New question', 'ds-link-btn', () => {
    teaserState.teaserSolved = false;
    teaserState.teaserId = getRandomBrainTeaser(teaserState.teaserId).id;
    sfx('tap');
    card.replaceWith(renderTeaser());
  });
  card.append(
    el('p', 'ds-eyebrow', '⚡ DAILY BRAIN TEASER'),
    heading,
    el('p', 'today-teaser__question', teaser.prompt),
    answers,
    feedback,
    el('p', 'today-teaser__rewards', `🏆 First correct answer today: +${TEASER_REWARD.xp} XP · 💎 ${TEASER_REWARD.diamonds}`),
    refresh,
  );
  return card;
}

/* ---------- spin + daily chest ---------- */
function renderRewards() {
  const section = el('section', 'today-rewards');
  section.setAttribute('aria-label', 'Daily rewards');

  const spinCard = el('div', 'today-card today-spin');
  const wheel = renderWheel('spin-wheel spin-wheel--mini');
  const spinText = el('div', 'today-spin__text');
  const spinButton = button('', 'ds-btn ds-btn--small', () => openSpinWheel());
  spinText.append(el('p', 'ds-eyebrow', '🎡 DAILY LUCKY SPIN'), el('h2'), el('p', 'ds-muted', 'Win XP, diamonds, stickers or a streak freeze!'), spinButton);
  spinCard.append(wheel, spinText);

  const chestCard = el('div', 'today-card today-chest');
  const chest = el('span', 'today-chest__icon', '🎁');
  chest.setAttribute('aria-hidden', 'true');
  const chestText = el('div');
  const claim = button('', 'ds-btn ds-btn--gold ds-btn--small', () => {
    if (!missionStatus().allDone || !claimDailyChest()) return;
    chest.textContent = '🎉';
    confetti(innerWidth / 2, innerHeight * 0.4, 90);
    celebrate(claim, DAILY_CHEST_REWARD, addRewards({ ...DAILY_CHEST_REWARD, reason: 'daily-chest' }));
  });
  chestText.append(el('p', 'ds-eyebrow', '🏆 DAILY REWARD'), el('h2', '', 'Daily chest'), el('p', 'ds-muted'), claim);
  chestCard.append(chest, chestText);
  section.append(spinCard, chestCard);

  const sync = (state) => {
    spinText.querySelector('h2').textContent = state.spinUsed ? 'Spin used today' : 'Free spin waiting!';
    spinButton.textContent = state.spinUsed ? 'COME BACK TOMORROW' : 'OPEN THE WHEEL 🎡';
    spinButton.disabled = state.spinUsed;
    wheel.classList.toggle('is-idle', !state.spinUsed);
    const { allDone, done } = missionStatus();
    chestText.querySelector('.ds-muted').textContent = state.dailyChestClaimed
      ? 'Collected. See you tomorrow!'
      : allDone
        ? `Ready! +${DAILY_CHEST_REWARD.xp} XP and 💎 ${DAILY_CHEST_REWARD.diamonds}`
        : `Finish all ${todayActivities.length} activities to unlock (${done}/${todayActivities.length}).`;
    claim.textContent = state.dailyChestClaimed ? 'CLAIMED ✓' : allDone ? 'OPEN' : '🔒 LOCKED';
    claim.disabled = state.dailyChestClaimed || !allDone;
    chestCard.classList.toggle('is-ready', allDone && !state.dailyChestClaimed);
    if (state.dailyChestClaimed) chest.textContent = '🎉';
  };
  sync(getState());
  bindToNode(section, sync);
  return section;
}

/* ---------- daily mission ---------- */
function renderMission() {
  const section = el('section', 'today-card today-mission');
  section.setAttribute('aria-labelledby', 'today-mission-title');
  const heading = el('h2', '', '🎯 Today’s learning mission');
  heading.id = 'today-mission-title';
  const goal = el('p', 'ds-muted');
  const nowCard = el('div', 'today-now');
  const list = el('ol', 'today-journey');
  section.append(heading, goal, nowCard, list);

  const sync = (state) => {
    const subject = getSubject();
    const status = missionStatus();
    const total = todayActivities.reduce((sum, { xp }) => sum + xp, 0);
    goal.textContent = `Finish 5 activities in ${subject.emoji} ${subject.name} (about 45 min) and earn up to ${total} XP.`;

    nowCard.replaceChildren();
    if (status.allDone) {
      nowCard.style.setProperty('--accent', '#2ed47a');
      nowCard.append(
        el('span', 'today-now__icon', '🏆'),
        el('div', 'today-now__body'),
      );
      nowCard.lastChild.append(el('p', 'ds-eyebrow', 'MISSION COMPLETE'), el('h3', '', 'You finished today’s mission!'), el('p', '', 'Come back tomorrow to keep your streak growing.'));
    } else {
      const activity = todayActivities[status.nextIndex];
      nowCard.style.setProperty('--accent', activity.color);
      const body = el('div', 'today-now__body');
      body.append(
        el('p', 'ds-eyebrow', status.done === 0 ? '⚡ START HERE' : '▶ UP NEXT'),
        el('h3', '', activity.title),
        el('p', '', activity.why),
        el('p', 'today-now__meta', `⏱ ${activity.minutes} min · ⚡ +${activity.xp} XP · Step ${status.nextIndex + 1} of ${todayActivities.length}`),
        button('START', 'ds-btn ds-btn--light', () => startActivity(activity)),
      );
      nowCard.append(el('span', 'today-now__icon', activity.icon), body);
    }

    list.replaceChildren(...todayActivities.map((activity, index) => {
      const done = state.missionDone.includes(activity.id);
      const current = index === status.nextIndex;
      const item = el('li', `today-journey__item${done ? ' is-done' : current ? ' is-current' : ' is-locked'}`);
      item.style.setProperty('--accent', activity.color);
      const node = el('span', 'today-journey__node', done ? '✓' : activity.icon);
      node.setAttribute('aria-hidden', 'true');
      const action = button('', 'today-journey__card', () => startActivity(activity));
      action.setAttribute('aria-label', `${activity.title}, ${done ? 'done, replay' : current ? 'start' : 'locked'}`);
      action.append(
        el('b', '', activity.title),
        el('small', '', `${activity.skill} · ⏱ ${activity.minutes} min`),
        el('span', 'today-journey__tag', done ? 'Done ✓' : current ? `+${activity.xp} XP` : '🔒'),
      );
      item.append(node, action);
      return item;
    }));
  };
  sync(getState());
  bindToNode(section, sync);
  return section;
}

function renderShortcuts() {
  const row = el('nav', 'today-shortcuts');
  row.setAttribute('aria-label', 'Quick links');
  for (const [icon, title, text, href] of [
    ['🗺️', 'Learning journey', 'Continue your chapter trail', '#/student/learn'],
    ['🥇', 'Gold League', 'See who you can pass today', '#/student/ranks'],
    ['🧠', 'Brain games', 'Train memory and focus', '#/student/cognitive'],
    ['🛍️', 'Shop', 'Spend your diamonds', '#/student/shop'],
  ]) {
    const item = link('', href, 'today-shortcut');
    item.append(el('span', '', icon), el('b', '', title), el('small', '', text));
    row.append(item);
  }
  return row;
}

export function renderTodayPage() {
  const page = el('section', 'today-page');
  page.setAttribute('aria-label', 'Today dashboard');
  const main = el('div', 'today-col');
  const side = el('div', 'today-col');
  main.append(renderWelcome(), renderMission());
  side.append(renderBuddy(), renderTeaser(), renderRewards());
  const grid = el('div', 'today-grid');
  grid.append(main, side);
  page.append(grid, renderShortcuts());
  return page;
}
