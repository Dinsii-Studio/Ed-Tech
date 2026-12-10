/**
 * Student profile. Sections, in order: Profile overview, Treasure room,
 * Next milestones, Badges & achievements and Chapter trophies.
 */
import { achievements } from '../progress/progress-page.js';
import { PLANS } from '../subscriptions/subscription-page.js';
import { journeySubjects } from '../learn/journey-data.js';
import { stickerCatalog } from '../today/today-data.js';
import { PROMOTE_COUNT, standings, studentEntry } from '../leaderboard/ranks-data.js';
import { mockSession } from '../../services/auth/mock-session.js';
import {
  JOURNEY_STEPS,
  XP_PER_LEVEL,
  bindToNode,
  getState,
  getSubject,
  levelFor,
  levelProgress,
  setName,
} from '../../shared/state/student-store.js';
import { el, progressBar, toast } from '../../shared/components/ui.js';

export const STREAK_MILESTONES = [3, 7, 14, 30];

function link(label, href, className) {
  const node = el('a', className, label);
  node.href = href;
  return node;
}

function section(className, icon, title, id) {
  const card = el('section', `profile-sec ${className}`);
  card.setAttribute('aria-labelledby', id);
  const heading = el('h2', 'profile-sec__title');
  heading.id = id;
  heading.append(el('span', 'profile-sec__icon', icon), el('span', '', title));
  card.append(heading);
  return card;
}

/* ---------- 1. profile overview ---------- */
function overviewTile(className, icon, label) {
  const tile = el(className.includes('is-link') ? 'a' : 'div', `profile-tile ${className}`);
  const value = el('b', 'profile-tile__value');
  const sub = el('small', 'profile-tile__sub');
  tile.append(el('span', 'profile-tile__icon', icon), el('span', 'profile-tile__label', label), value, sub);
  return { tile, value, sub };
}

function renderOverview() {
  const card = el('section', 'profile-overview');
  card.setAttribute('aria-labelledby', 'profile-title');

  const top = el('div', 'profile-overview__top');
  const avatar = el('span', 'profile-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const text = el('div', 'profile-overview__text');
  const title = el('h1', 'ds-visually-hidden', 'My profile');
  title.id = 'profile-title';
  const nameLabel = el('label', 'profile-name');
  const nameInput = el('input');
  nameInput.maxLength = 20;
  nameInput.setAttribute('aria-label', 'Your name');
  nameInput.addEventListener('change', () => {
    setName(nameInput.value);
    nameInput.value = getState().name;
    toast('Name saved for this session ✅');
  });
  nameLabel.append(nameInput, el('span', '', '✏️'));
  const meta = el('p', 'profile-overview__meta');
  text.append(el('small', 'ds-eyebrow', 'MY PROFILE'), title, nameLabel, meta);
  top.append(avatar, text);

  const grid = el('div', 'profile-overview__grid');
  const level = overviewTile('is-level', '⭐', 'Level');
  const levelBar = progressBar(0, 'Progress to next level', 'ds-bar--light');
  level.tile.append(levelBar);
  const streak = overviewTile('is-streak', '🔥', 'Streak');
  const gems = overviewTile('is-gems', '💎', 'Diamonds');
  const plan = overviewTile('is-plan is-link', '', 'Plan');
  plan.tile.href = '#/student/subscription';
  grid.append(level.tile, streak.tile, gems.tile, plan.tile);

  const logout = link('Log out', './src/features/auth/login-ui.html#role', 'ds-btn ds-btn--danger ds-btn--small profile-logout');
  logout.addEventListener('click', () => mockSession.clear());
  card.append(top, grid, logout);

  const sync = (state) => {
    const lv = levelFor(state.xp);
    avatar.textContent = state.avatar;
    if (document.activeElement !== nameInput) nameInput.value = state.name;
    meta.textContent = `${state.classLabel} · ⚡ ${state.xp.toLocaleString('en-IN')} XP`;
    level.value.textContent = `Lv ${lv}`;
    level.sub.textContent = `${XP_PER_LEVEL - state.xp % XP_PER_LEVEL} XP to Lv ${lv + 1}`;
    levelBar.firstChild.style.width = `${Math.round(levelProgress(state.xp) * 100)}%`;
    levelBar.setAttribute('aria-valuenow', String(Math.round(levelProgress(state.xp) * 100)));
    streak.value.textContent = `${state.streak} days`;
    streak.sub.textContent = `🧊 ${state.streakFreezes} freeze${state.streakFreezes === 1 ? '' : 's'}`;
    gems.value.textContent = state.diamonds.toLocaleString('en-IN');
    gems.sub.textContent = 'Spend them in the Shop';
    const current = PLANS[state.plan];
    plan.tile.querySelector('.profile-tile__icon').textContent = current.icon;
    plan.value.textContent = current.name;
    plan.sub.textContent = state.plan === 'free' ? 'Upgrade ›' : 'Manage ›';
    plan.tile.setAttribute('aria-label', `Subscription: ${current.name} plan. ${state.plan === 'free' ? 'Upgrade' : 'Manage'}`);
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

/* ---------- 2. treasure room ---------- */
function renderTreasure() {
  const card = section('profile-treasure', '🗝️', 'Treasure room', 'profile-treasure-title');
  const vault = el('div', 'profile-treasure__vault');
  const shelf = el('div', 'profile-treasure__shelf');
  card.append(vault, shelf, link('GO TO TODAY’S CHEST ›', '#/student/today', 'ds-btn ds-btn--small ds-btn--ghost profile-treasure__go'));

  const sync = (state) => {
    vault.replaceChildren(...[
      ['💎', state.diamonds.toLocaleString('en-IN'), 'Diamonds'],
      ['🧊', String(state.streakFreezes), 'Streak freezes'],
      ['🧩', `${state.stickers.length}/${stickerCatalog.length}`, 'Stickers'],
      ['📦', String(state.orders.length), 'Shop orders'],
    ].map(([icon, value, label]) => {
      const item = el('div', 'profile-treasure__item');
      item.append(el('span', '', icon), el('b', '', value), el('small', '', label));
      return item;
    }));
    const owned = stickerCatalog.filter(({ id }) => state.stickers.includes(id));
    shelf.replaceChildren(
      el('small', 'ds-label', 'Latest stickers'),
      owned.length
        ? el('p', 'profile-treasure__stickers', owned.slice(-6).map(({ icon }) => icon).join(' '))
        : el('p', 'ds-muted', 'No stickers yet. Win them from the lucky spin and the daily chest.'),
    );
    shelf.querySelector('.profile-treasure__stickers')?.setAttribute('aria-label', owned.slice(-6).map(({ name }) => name).join(', '));
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

/* ---------- 3. next milestones ---------- */
export function nextMilestones(state) {
  const items = [];
  const lv = levelFor(state.xp);
  items.push({
    icon: '⭐',
    title: `Reach Level ${lv + 1}`,
    detail: `${XP_PER_LEVEL - state.xp % XP_PER_LEVEL} XP to go`,
    percent: levelProgress(state.xp) * 100,
  });

  const streakGoal = STREAK_MILESTONES.find((days) => days > state.streak);
  if (streakGoal) {
    items.push({
      icon: '🔥',
      title: `${streakGoal}-day streak`,
      detail: `${streakGoal - state.streak} more day${streakGoal - state.streak === 1 ? '' : 's'} of learning`,
      percent: state.streak / streakGoal * 100,
    });
  }

  const subject = getSubject();
  const progress = state.journey[subject.id];
  const open = progress.findIndex((steps) => steps < JOURNEY_STEPS);
  if (open >= 0) {
    const chapter = subject.chapters[open];
    items.push({
      icon: '🏆',
      title: `${chapter.name} trophy`,
      detail: `${subject.emoji} ${subject.name} · ${JOURNEY_STEPS - progress[open]} step${JOURNEY_STEPS - progress[open] === 1 ? '' : 's'} left`,
      percent: progress[open] / JOURNEY_STEPS * 100,
    });
  }

  const rows = standings('league', studentEntry(state));
  const index = rows.findIndex((row) => row.me);
  if (index >= PROMOTE_COUNT) {
    const mine = rows[index].score;
    const cutoff = rows[PROMOTE_COUNT - 1].score;
    items.push({
      icon: '💠',
      title: `League top ${PROMOTE_COUNT}`,
      detail: `${(cutoff - mine + 1).toLocaleString('en-IN')} weekly XP to the promotion zone`,
      percent: Math.min(96, mine / cutoff * 100),
    });
  }
  return items;
}

function renderMilestones() {
  const card = section('profile-milestones', '🎯', 'Next milestones', 'profile-milestones-title');
  const list = el('ul', 'profile-milestones__list');
  card.append(list);
  const sync = (state) => {
    list.replaceChildren(...nextMilestones(state).map(({ icon, title, detail, percent }) => {
      const item = el('li', 'profile-milestone');
      const text = el('div', 'profile-milestone__text');
      text.append(el('b', '', title), progressBar(percent, `${title} progress`), el('small', 'ds-muted', detail));
      item.append(el('span', 'profile-milestone__icon', icon), text);
      return item;
    }));
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

/* ---------- 4. badges & achievements ---------- */
function renderBadges() {
  const card = section('profile-badges', '🏅', 'Badges & achievements', 'profile-badges-title');
  const summary = el('p', 'ds-muted');
  const grid = el('ul', 'profile-badges__grid');
  card.append(summary, grid);
  const sync = (state) => {
    const list = achievements(state);
    const earned = list.filter((badge) => badge.earned).length;
    summary.textContent = `${earned} of ${list.length} earned`;
    grid.replaceChildren(...list.map((badge) => {
      const item = el('li', `profile-badge${badge.earned ? ' is-on' : ''}`);
      const current = Math.min(badge.current, badge.target);
      item.append(
        el('span', 'profile-badge__icon', badge.icon),
        el('b', '', badge.name),
        el('small', '', badge.earned ? 'Earned ✓' : badge.hint),
      );
      if (!badge.earned) {
        item.append(progressBar(current / badge.target * 100, `${badge.name} progress`, 'ds-bar--thin'));
        item.append(el('em', '', `${current.toLocaleString('en-IN')} / ${badge.target.toLocaleString('en-IN')}`));
      }
      return item;
    }));
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

/* ---------- 5. chapter trophies ---------- */
function renderTrophies() {
  const card = section('profile-trophies', '🏆', 'Chapter trophies', 'profile-trophies-title');
  const summary = el('p', 'ds-muted');
  const shelves = el('div', 'profile-trophies__shelves');
  card.append(summary, shelves);
  const sync = (state) => {
    let won = 0;
    let total = 0;
    shelves.replaceChildren(...journeySubjects.map((subject) => {
      const progress = state.journey[subject.id];
      const mastered = progress.filter((steps) => steps >= JOURNEY_STEPS).length;
      won += mastered;
      total += subject.chapters.length;
      const shelf = el('div', 'profile-shelf');
      shelf.style.setProperty('--accent', subject.color);
      const head = el('p', 'profile-shelf__head');
      head.append(el('b', '', `${subject.emoji} ${subject.name}`), el('small', '', `${mastered}/${subject.chapters.length}`));
      const row = el('ul', 'profile-shelf__row');
      row.setAttribute('aria-label', `${subject.name} chapter trophies`);
      subject.chapters.forEach((chapter, index) => {
        const done = progress[index] >= JOURNEY_STEPS;
        const item = el('li', `profile-trophy${done ? ' is-on' : progress[index] > 0 ? ' is-started' : ''}`);
        item.append(
          el('span', 'profile-trophy__cup', done ? '🏆' : chapter.emoji),
          el('small', '', chapter.name),
          el('em', '', done ? 'Won' : `${progress[index]}/${JOURNEY_STEPS}`),
        );
        item.setAttribute('aria-label', `${chapter.name}: ${done ? 'trophy won' : `${progress[index]} of ${JOURNEY_STEPS} steps`}`);
        row.append(item);
      });
      shelf.append(head, row);
      return shelf;
    }));
    summary.textContent = won
      ? `${won} of ${total} trophies won. Finish a chapter test to win the next one!`
      : `0 of ${total} trophies yet. Finish all ${JOURNEY_STEPS} steps of a chapter to win your first!`;
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}

export function renderProfilePage() {
  const page = el('section', 'profile-page ds-page');
  page.setAttribute('aria-labelledby', 'profile-title');
  const back = link('← Back to Today', '#/student/today', 'ds-back');
  const grid = el('div', 'profile-grid');
  grid.append(renderTreasure(), renderMilestones(), renderBadges(), renderTrophies());
  page.append(back, renderOverview(), grid, el('p', 'ds-note', 'Profile changes and rewards are kept only for this browser session and are not saved to a server.'));
  return page;
}
