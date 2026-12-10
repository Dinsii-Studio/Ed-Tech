/**
 * Today hero card (prototype `.td-hero`): greeting, identity, daily mission
 * progress, streak status and this week's activity row.
 */
import { MISSION_MINUTES, todayActivities } from './today-data.js';
import { bindToNode, getState, levelFor } from '../../shared/state/student-store.js';
import { el } from '../../shared/components/ui.js';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return ['🌙', 'UP LATE? A QUICK ONE!'];
  if (hour < 12) return ['☀️', 'GOOD MORNING'];
  if (hour < 17) return ['🌤️', 'GOOD AFTERNOON'];
  if (hour < 21) return ['🌆', 'GOOD EVENING'];
  return ['🌙', 'A CALM NIGHT SESSION'];
}

/** Time left until midnight, e.g. "4h 05m". */
export function timeLeftToday(now = new Date()) {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const ms = midnight - now;
  return `${Math.floor(ms / 36e5)}h ${String(Math.floor((ms % 36e5) / 6e4)).padStart(2, '0')}m`;
}

/** Mission progress derived from the store: done count, next index, minutes left. */
export function missionStatus(state = getState()) {
  const nextIndex = todayActivities.findIndex(({ id }) => !state.missionDone.includes(id));
  const minutesDone = todayActivities
    .filter(({ id }) => state.missionDone.includes(id))
    .reduce((sum, { minutes }) => sum + minutes, 0);
  return {
    done: state.missionDone.length,
    total: todayActivities.length,
    nextIndex,
    allDone: nextIndex < 0,
    minutesLeft: MISSION_MINUTES - minutesDone,
    percent: Math.round(state.missionDone.length / todayActivities.length * 100),
  };
}

export function renderTodayHero() {
  const card = el('section', 'today-hero');
  card.setAttribute('aria-labelledby', 'today-heading');
  const blobA = el('i', 'today-hero__blob is-a');
  const blobB = el('i', 'today-hero__blob is-b');
  const sparkA = el('span', 'today-hero__float', '✨');
  const sparkB = el('span', 'today-hero__float is-late', '⭐');
  for (const node of [blobA, blobB, sparkA, sparkB]) node.setAttribute('aria-hidden', 'true');

  const top = el('div', 'today-hero__top');
  const avatar = el('a', 'today-hero__avatar');
  avatar.href = '#/student/profile';
  avatar.setAttribute('aria-label', 'Open my profile');
  const identity = el('div', 'today-hero__identity');
  const [icon, hello] = greeting();
  const heading = el('h1', 'today-hero__name');
  heading.id = 'today-heading';
  const chips = el('div', 'today-hero__chips');
  const classChip = el('span', 'today-hero__chip');
  const profileChip = el('a', 'today-hero__chip is-link', '👤 My profile ›');
  profileChip.href = '#/student/profile';
  chips.append(classChip, profileChip);
  identity.append(el('small', 'today-hero__hello', `${icon} ${hello}`), heading, chips);
  top.append(avatar, identity);

  const line = el('p', 'today-hero__line');
  const progressHead = el('div', 'today-hero__progress-head');
  const percentText = el('span');
  progressHead.append(el('b', '', 'Daily learning progress'), percentText);
  const segments = el('div', 'today-hero__segments');
  segments.setAttribute('role', 'progressbar');
  segments.setAttribute('aria-label', 'Daily learning progress');
  segments.setAttribute('aria-valuemin', '0');
  segments.setAttribute('aria-valuemax', '100');

  const status = el('div', 'today-hero__status');
  const streakChip = el('span');
  const safeChip = el('span');
  const xpChip = el('span');
  status.append(streakChip, safeChip, xpChip);

  const week = el('div', 'today-hero__week');
  week.setAttribute('aria-label', 'This week’s learning days');

  card.append(blobA, blobB, sparkA, sparkB, top, line, progressHead, segments, status, week);

  const sync = (state) => {
    const mission = missionStatus(state);
    avatar.textContent = state.avatar;
    heading.textContent = `Hi, ${state.name}! 👋`;
    classChip.textContent = `🎓 ${state.classLabel} · Lv ${levelFor(state.xp)}`;
    line.textContent = mission.allDone
      ? 'Mission complete! Amazing work today 🎉'
      : mission.done === 0
        ? `Your ${MISSION_MINUTES}-minute mission is ready. Start with a quick warm-up!`
        : `${mission.done} of ${mission.total} done · ${mission.minutesLeft} min to go. Keep the momentum!`;
    percentText.textContent = `${mission.percent}%`;
    segments.setAttribute('aria-valuenow', String(mission.percent));
    segments.replaceChildren(...todayActivities.map((activity, index) => {
      const done = state.missionDone.includes(activity.id);
      const segment = el('i', done ? 'is-on' : index === mission.nextIndex ? 'is-current' : '');
      segment.style.setProperty('--k', String(index));
      return segment;
    }));

    streakChip.textContent = `🔥 ${state.streak}-day streak`;
    safeChip.textContent = mission.done ? '✅ Streak safe today' : `⏳ Ends in ${timeLeftToday()}`;
    xpChip.textContent = `⚡ ${state.xpToday} / ${state.xpTarget} XP today`;

    const today = new Date();
    week.replaceChildren(...[6, 5, 4, 3, 2, 1, 0].map((daysAgo) => {
      const date = new Date(today);
      date.setDate(today.getDate() - daysAgo);
      // Mock history: every earlier day this week was a learning day.
      const on = daysAgo > 0 || mission.done > 0;
      const day = el('span', `today-hero__day${on ? ' is-on' : ''}${daysAgo === 0 ? ' is-today' : ''}`);
      day.append(el('i', '', on ? '✓' : daysAgo === 0 ? '?' : ''), el('small', '', daysAgo === 0 ? 'Today' : WEEKDAYS[date.getDay()]));
      return day;
    }));
  };
  sync(getState());
  bindToNode(card, sync);

  // Keep the "ends in" countdown fresh while the hero is on screen.
  const timer = setInterval(() => {
    if (!card.isConnected) {
      clearInterval(timer);
      return;
    }
    if (!missionStatus().done) safeChip.textContent = `⏳ Ends in ${timeLeftToday()}`;
  }, 30_000);
  return card;
}
