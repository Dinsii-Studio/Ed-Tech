import { studentPages } from '../../app/routes.js';
import { renderApplicationLayout } from './application-layout.js';
import { openChapterSheet, openSubjectSheet } from '../components/pickers.js';
import {
  bindToNode,
  getState,
  getSubject,
  levelFor,
  levelProgress,
  XP_PER_LEVEL,
} from '../state/student-store.js';
import { button, el, openSheet, sfx, toast } from '../components/ui.js';

const dashboardTabs = [
  { path: '/student/today', label: 'Today', icon: '☀️' },
  { path: '/student/learn', label: 'Learn', icon: '🗺️' },
  { path: '/student/cognitive', label: 'Cognitive', icon: '🧠' },
  { path: '/student/ranks', label: 'Ranks', icon: '🏆' },
  { path: '/student/progress', label: 'Progress', icon: '📈' },
  { path: '/student/shop', label: 'Shop', icon: '🛍️' },
];

function openStreakSheet() {
  const { streak, streakFreezes } = getState();
  openSheet({
    title: `🔥 ${streak}-day streak`,
    render(body) {
      const week = el('div', 'ds-week');
      ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((day, index) => {
        const item = el('span', `ds-week__day${index < 6 ? ' is-on' : ' is-today'}`);
        item.append(el('i', '', index < 6 ? '✓' : '?'), el('small', '', day));
        week.append(item);
      });
      const milestones = el('div', 'ds-milestones');
      for (const [days, icon, name] of [[3, '🎁', 'Chest'], [7, '🏅', 'Badge'], [14, '🎡', 'Mega spin'], [30, '👑', 'Crown']]) {
        const item = el('div', `ds-milestone${streak >= days ? ' is-on' : ''}`);
        item.append(el('span', '', icon), el('b', '', `Day ${days}`), el('small', '', name));
        milestones.append(item);
      }
      body.append(
        el('p', 'ds-muted', 'Learn a little every day to keep your flame burning. Today counts as soon as you finish one activity.'),
        week,
        milestones,
        el('p', 'ds-note', `🧊 ${streakFreezes} streak freeze${streakFreezes === 1 ? '' : 's'} protect your streak if you miss a day.`),
      );
    },
  });
}

function createStudentHeader() {
  const header = el('header', 'app-header student-header');
  const top = el('div', 'student-header__top');

  const left = el('div', 'student-header__group');
  const chapters = button('', 'student-pill student-pill--chapters', () => openChapterSheet());
  chapters.setAttribute('aria-haspopup', 'dialog');
  chapters.append(el('span', 'student-pill__icon', '▦'), el('span', 'student-pill__text', 'Chapters'));
  chapters.setAttribute('aria-label', 'Open chapters');

  const subject = button('', 'student-pill student-pill--subject', () => openSubjectSheet());
  subject.setAttribute('aria-haspopup', 'dialog');
  const subjectEmoji = el('span', 'student-pill__icon');
  const subjectName = el('span', 'student-pill__text');
  subject.append(subjectEmoji, subjectName, el('span', 'student-pill__chev', '▾'));
  left.append(chapters, subject);

  const right = el('div', 'student-header__group student-header__stats');
  const streak = button('', 'student-stat student-stat--streak', () => openStreakSheet());
  streak.append(el('span', 'student-stat__flame', '🔥'), el('b'), el('small', '', 'DAY'));

  const diamonds = button('', 'student-stat student-stat--diamonds', () => {
    sfx('tap');
    toast(`💎 ${getState().diamonds} diamonds. Finish activities and open chests to earn more!`);
  });
  diamonds.append(el('span', '', '💎'), el('b'));

  const xp = button('', 'student-stat student-stat--xp', () => {
    const { xp: total } = getState();
    sfx('tap');
    toast(`⭐ Level ${levelFor(total)} · ${XP_PER_LEVEL - total % XP_PER_LEVEL} XP to Level ${levelFor(total) + 1}`);
  });
  const xpTrack = el('span', 'student-header__xp-track');
  xpTrack.append(el('i'));
  xp.append(el('span', 'student-stat__bolt', '⚡'), el('b', 'student-header__xp-value'), el('small', 'student-stat__level'), xpTrack);
  right.append(streak, diamonds, xp);

  top.append(left, right);
  header.append(top);

  const sync = (state, change) => {
    document.body.classList.toggle('ds-calm', state.settings.calmMode);
    const current = getSubject();
    subjectEmoji.textContent = current.emoji;
    subjectName.textContent = current.name;
    subject.setAttribute('aria-label', `Subject: ${current.name}. Change subject`);
    streak.querySelector('b').textContent = String(state.streak);
    streak.setAttribute('aria-label', `${state.streak} day learning streak`);
    diamonds.querySelector('b').textContent = state.diamonds.toLocaleString('en-IN');
    diamonds.setAttribute('aria-label', `${state.diamonds} diamonds`);
    const level = levelFor(state.xp);
    xp.querySelector('.student-header__xp-value').textContent = state.xp.toLocaleString('en-IN');
    xp.querySelector('.student-stat__level').textContent = `Lv ${level}`;
    xp.setAttribute('aria-label', `Level ${level}, ${state.xp} XP`);
    xpTrack.firstChild.style.width = `${Math.round(levelProgress(state.xp) * 100)}%`;
    if (change?.type === 'rewards') {
      for (const node of [change.diamonds ? diamonds : null, change.xp ? xp : null]) {
        if (!node) continue;
        node.classList.remove('is-bump');
        void node.offsetWidth;
        node.classList.add('is-bump');
      }
    } else if (change?.type === 'spend') {
      diamonds.classList.remove('is-bump');
      void diamonds.offsetWidth;
      diamonds.classList.add('is-bump');
    }
  };
  sync(getState());
  bindToNode(header, sync);
  return header;
}

export function renderStudentLayout(activePage, content) {
  const shell = renderApplicationLayout('Student app', activePage, studentPages, content);
  shell.classList.add('app-shell--student');
  shell.querySelector('.app-header').replaceWith(createStudentHeader());
  const demo = el('p', 'student-demo-note', 'Demo mode · progress, rewards and purchases are simulated and reset on reload');
  shell.querySelector('.app-main').prepend(demo);

  const nav = shell.querySelector('.app-nav');
  nav.classList.add('student-nav');
  nav.setAttribute('aria-label', 'Student app sections');
  nav.replaceChildren();
  for (const tab of dashboardTabs) {
    const link = el('a', 'student-nav__link');
    link.href = `#${tab.path}`;
    link.setAttribute('aria-label', tab.label);
    if (tab.path === activePage.path) link.setAttribute('aria-current', 'page');
    link.append(el('span', 'student-nav__icon', tab.icon), el('span', 'student-nav__label', tab.label));
    nav.append(link);
  }
  // Pages without a tab (Profile, Subscription) still need a way back.
  if (!dashboardTabs.some((tab) => tab.path === activePage.path)) shell.classList.add('app-shell--subpage');
  window.scrollTo({ top: 0 });
  return shell;
}
