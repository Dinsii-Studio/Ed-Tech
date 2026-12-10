/**
 * Today's mission (prototype "Today's Mission" card, "current activity" card
 * and "Today's Learning Journey"). Activities unlock in order; each one runs a
 * short quiz built from the current chapter and pays XP once.
 */
import { brainGymQuestions, MISSION_MINUTES, todayActivities } from './today-data.js';
import { missionStatus } from './today-hero.js';
import {
  addRewards,
  bindToNode,
  completeMissionActivity,
  getState,
  getSubject,
} from '../../shared/state/student-store.js';
import { runQuickQuiz } from '../../shared/components/quick-quiz.js';
import { button, celebrate, el, progressBar, sfx, toast } from '../../shared/components/ui.js';

export const MISSION_TOTAL_XP = todayActivities.reduce((sum, { xp }) => sum + xp, 0);

/** Questions for an activity, taken from the current and previous chapters. */
export function activityQuestions(activityId, state = getState()) {
  const subject = getSubject(state.subjectId);
  const chapter = subject.chapters[state.chapterIndex];
  const previous = subject.chapters[Math.max(0, state.chapterIndex - 1)];
  switch (activityId) {
    case 'warm': return previous.questions;
    case 'gym': return brainGymQuestions.slice(0, 3);
    case 'check': return [chapter.questions[0], previous.questions.at(-1), brainGymQuestions[3]];
    default: return chapter.questions;
  }
}

export function startActivity(activity) {
  const state = getState();
  const status = missionStatus(state);
  const replay = state.missionDone.includes(activity.id);
  if (!replay && todayActivities.indexOf(activity) !== status.nextIndex) {
    sfx('lock');
    toast(`🔒 Finish “${todayActivities[status.nextIndex].title}” first`);
    return;
  }
  sfx('tap');
  runQuickQuiz({
    title: `${activity.icon} ${activity.title}`,
    eyebrow: activity.skill.toUpperCase(),
    questions: activityQuestions(activity.id, state),
    rewardText: replay ? 'Replay: great practice! XP is paid once a day.' : `+${activity.xp} XP for finishing`,
    onComplete(result) {
      if (!result || replay || !completeMissionActivity(activity.id)) return;
      const rewards = { xp: activity.xp, diamonds: result.stars === 3 ? 3 : 0 };
      celebrate(result.anchor, rewards, addRewards({ ...rewards, reason: `mission-${activity.id}` }));
      if (missionStatus().allDone) setTimeout(() => toast('🏆 Mission complete! Great work today.'), 800);
    },
  });
}

function renderGoalCard() {
  const card = el('section', 'today-sec today-mission');
  card.setAttribute('aria-labelledby', 'today-mission-title');
  const head = el('div', 'today-sec__head');
  const heading = el('h2', 'today-sec__title');
  heading.id = 'today-mission-title';
  heading.append(el('span', 'today-sec__icon', '🎯'), el('span', '', 'Today’s mission'));
  head.append(heading);

  const goal = el('p', 'today-mission__goal');
  const chips = el('div', 'today-mission__chips');
  const objectives = el('ul', 'today-mission__objectives');
  objectives.setAttribute('aria-label', 'Mission objectives');
  const bar = progressBar(0, 'Mission progress');
  const foot = el('div', 'today-mission__foot');
  card.append(head, goal, chips, objectives, bar, foot);

  const sync = (state) => {
    const subject = getSubject();
    const chapter = subject.chapters[state.chapterIndex];
    const previous = subject.chapters[Math.max(0, state.chapterIndex - 1)];
    const status = missionStatus(state);
    goal.replaceChildren('Finish your ', el('b', '', `${MISSION_MINUTES}-minute`), ' mission and earn up to ', el('b', '', `${MISSION_TOTAL_XP} XP`), '.');
    chips.replaceChildren(...[`⏱ ${MISSION_MINUTES} min`, `🧭 ${status.total} activities`, `${subject.emoji} ${subject.name}`].map((text) => el('span', '', text)));
    const done = (ids) => ids.every((id) => state.missionDone.includes(id));
    objectives.replaceChildren(...[
      ['🧠', `Recall ${previous.name}`, ['warm']],
      ['📘', `Understand ${chapter.name}`, ['learn', 'practice']],
      ['⚡', 'Train attention and speed', ['gym']],
      ['📝', 'Check in and reflect', ['check']],
    ].map(([icon, text, ids]) => {
      const ok = done(ids);
      const item = el('li', ok ? 'is-done' : '');
      item.append(el('i', '', ok ? '✓' : ''), el('span', '', `${icon} ${text}`));
      return item;
    }));
    bar.firstChild.style.width = `${status.percent}%`;
    bar.setAttribute('aria-valuenow', String(status.percent));
    foot.replaceChildren(
      el('span', '', `${status.done} of ${status.total} done`),
      el('span', '', status.allDone ? 'All done!' : `${status.minutesLeft} min left`),
    );
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

function renderNowCard() {
  const card = el('section', 'today-now');
  card.setAttribute('aria-label', 'Current activity');
  const sync = (state) => {
    const status = missionStatus(state);
    card.classList.toggle('is-done', status.allDone);
    if (status.allDone) {
      card.style.setProperty('--accent', '#00c58a');
      const replay = button('🔁 Play a bonus brain gym', 'today-now__go', () => startActivity(todayActivities.find(({ id }) => id === 'gym')));
      card.replaceChildren(
        el('span', 'today-now__icon', '🏆'),
        el('small', 'today-now__eyebrow', 'MISSION COMPLETE'),
        el('h2', '', 'You finished today’s mission!'),
        el('p', 'today-now__why', 'Your brain just got stronger. Come back tomorrow to keep your streak growing.'),
        replay,
      );
      return;
    }
    const activity = todayActivities[status.nextIndex];
    card.style.setProperty('--accent', activity.color);
    const row = el('div', 'today-now__row');
    const tags = el('div', 'today-now__tags');
    tags.append(el('span', '', getSubject().name), el('span', '', `🎯 ${activity.skill.split(' · ')[0]}`));
    const titleBox = el('div');
    titleBox.append(el('h2', '', activity.title), tags);
    row.append(el('span', 'today-now__icon', activity.icon), titleBox);
    const why = el('p', 'today-now__why');
    why.append(el('b', '', 'Why this? '), activity.why);
    const facts = el('div', 'today-now__facts');
    facts.append(el('span', '', `⏱ ${activity.minutes} min`), el('span', '', `⚡ +${activity.xp} XP`), el('span', '', `Step ${status.nextIndex + 1} of ${status.total}`));
    const go = button('START', 'today-now__go', () => startActivity(activity));
    const shine = el('i', 'today-now__shine');
    shine.setAttribute('aria-hidden', 'true');
    card.replaceChildren(
      shine,
      el('small', 'today-now__eyebrow', status.done === 0 ? '⚡ QUICK START · START HERE' : '▶ CONTINUE YOUR MISSION'),
      row,
      why,
      facts,
      go,
    );
  };
  sync(getState());
  bindToNode(card, (state, change) => { if (['mission', 'subject', 'chapter', 'reset'].includes(change.type)) sync(state); });
  return card;
}

function renderJourney() {
  const card = el('section', 'today-sec today-journey');
  card.setAttribute('aria-labelledby', 'today-journey-title');
  const head = el('div', 'today-sec__head');
  const heading = el('h2', 'today-sec__title');
  heading.id = 'today-journey-title';
  heading.append(el('span', 'today-sec__icon', '🧭'), el('span', '', 'Today’s learning journey'));
  const count = el('span', 'today-sec__tag');
  head.append(heading, count);
  const list = el('ol', 'today-journey__list');
  card.append(head, list);
  const open = new Set();

  const sync = (state) => {
    const status = missionStatus(state);
    count.textContent = `${status.done}/${status.total}`;
    list.replaceChildren(...todayActivities.map((activity, index) => {
      const done = state.missionDone.includes(activity.id);
      const current = index === status.nextIndex;
      const item = el('li', `today-journey__item ${done ? 'is-done' : current ? 'is-current' : 'is-locked'}${open.has(activity.id) ? ' is-open' : ''}`);
      item.style.setProperty('--accent', activity.color);
      const node = el('span', 'today-journey__node', activity.icon);
      node.setAttribute('aria-hidden', 'true');
      if (done) node.append(el('b', '', '✓'));

      const toggle = button('', 'today-journey__card', () => {
        if (open.has(activity.id)) open.delete(activity.id);
        else open.add(activity.id);
        sfx('tap');
        sync(getState());
      });
      toggle.setAttribute('aria-expanded', String(open.has(activity.id)));
      const meta = el('span', 'today-journey__meta');
      meta.append(el('span', '', `⏱ ${activity.minutes} min`), el('span', '', done ? 'Done ✓' : `+${activity.xp} XP`));
      toggle.append(el('b', '', activity.title), el('small', '', activity.skill), meta);

      const details = el('div', 'today-journey__details');
      details.hidden = !open.has(activity.id);
      details.append(el('p', '', activity.why));
      if (done || current) {
        details.append(button(done ? 'REPLAY' : 'START', `ds-btn ds-btn--small${done ? ' ds-btn--ghost' : ''}`, () => startActivity(activity)));
      } else {
        details.append(el('p', 'today-journey__lock', `🔒 Unlocks after “${todayActivities[status.nextIndex].title}”`));
      }
      const body = el('div', 'today-journey__body');
      body.append(toggle, details);
      item.append(node, body);
      return item;
    }));
  };
  sync(getState());
  bindToNode(card, (state, change) => { if (['mission', 'reset'].includes(change.type)) sync(state); });
  return card;
}

export function renderTodayMission() {
  return { goal: renderGoalCard(), now: renderNowCard(), journey: renderJourney() };
}
