import { studentTotals } from '../progress/progress-page.js';
import { PLANS } from '../subscriptions/subscription-page.js';
import { mockSession } from '../../services/auth/mock-session.js';
import {
  bindToNode,
  getState,
  levelFor,
  setName,
  updateSettings,
} from '../../shared/state/student-store.js';
import { button, el, sfx, toast } from '../../shared/components/ui.js';

function backLink() {
  const back = el('a', 'ds-back', '← Back to Today');
  back.href = '#/student/today';
  return back;
}

function toggle(key, icon, title, description) {
  const row = el('div', 'ds-setting');
  const text = el('span', 'ds-setting__text');
  text.append(el('b', '', title), el('small', '', description));
  const control = button('', 'ds-switch', () => {
    updateSettings({ [key]: !getState().settings[key] });
    control.setAttribute('aria-checked', String(getState().settings[key]));
    sfx('tap');
  });
  control.setAttribute('role', 'switch');
  control.setAttribute('aria-checked', String(getState().settings[key]));
  control.setAttribute('aria-label', title);
  row.append(el('span', 'ds-setting__icon', icon), text, control);
  return row;
}

export function renderProfilePage() {
  const page = el('section', 'profile-page ds-page');
  page.setAttribute('aria-labelledby', 'profile-title');
  const state = getState();
  const totals = studentTotals(state);

  const hero = el('div', 'ds-hero');
  const top = el('div', 'ds-hero__top');
  const avatar = el('span', 'profile-avatar', state.avatar);
  avatar.setAttribute('aria-hidden', 'true');
  const text = el('div');
  const title = el('h1', 'ds-visually-hidden', 'My profile');
  title.id = 'profile-title';
  const nameLabel = el('label', 'profile-name');
  const nameInput = el('input');
  nameInput.value = state.name;
  nameInput.maxLength = 20;
  nameInput.setAttribute('aria-label', 'Your name');
  nameInput.addEventListener('change', () => { setName(nameInput.value); nameInput.value = getState().name; toast('Name saved for this session ✅'); });
  nameLabel.append(nameInput, el('span', '', '✏️'));
  const level = el('p');
  text.append(el('small', 'ds-eyebrow', 'MY PROFILE'), title, nameLabel, level);
  top.append(avatar, text);
  const chips = el('div', 'ds-hero__chips');
  hero.append(top, chips);

  const tiles = el('div', 'ds-tiles');
  for (const [icon, value, label] of [['📚', totals.steps, 'Steps done'], ['🏆', totals.mastered, 'Chapters mastered'], ['🔥', state.streak, 'Day streak'], ['🧩', state.stickers.length, 'Stickers']]) {
    const tile = el('div', 'ds-tile');
    tile.append(el('span', '', icon), el('b', '', String(value)), el('small', '', label));
    tiles.append(tile);
  }

  const plan = el('a', 'ds-card profile-plan');
  plan.href = '#/student/subscription';

  const settings = el('div', 'ds-card');
  settings.append(el('h2', '', '⚙️ Settings'), toggle('sound', '🔔', 'Sound effects', 'Taps, chests and celebrations'), toggle('calmMode', '🧘', 'Calm mode', 'Fewer animations and effects'));

  const account = el('div', 'ds-card');
  const logout = el('a', 'ds-btn ds-btn--danger', 'Log out');
  logout.href = './src/features/auth/login-ui.html#role';
  logout.addEventListener('click', () => mockSession.clear());
  account.append(
    el('h2', '', '👤 Account'),
    el('p', 'ds-muted', `${state.classLabel} · Language: English · Signed in with the mock account.`),
    el('p', 'ds-note', 'Profile changes are kept only for this browser session and are not saved to a server.'),
    logout,
  );

  const sync = (current) => {
    level.textContent = `${current.classLabel} · Level ${levelFor(current.xp)} · ⚡ ${current.xp.toLocaleString('en-IN')} XP`;
    chips.replaceChildren(...[`${PLANS[current.plan].icon} ${PLANS[current.plan].name} plan`, `💎 ${current.diamonds}`, `🧊 ${current.streakFreezes} freeze${current.streakFreezes === 1 ? '' : 's'}`].map((chip) => el('span', '', chip)));
    plan.replaceChildren(el('span', 'ds-setting__icon', PLANS[current.plan].icon), el('span', 'ds-setting__text'), el('span', 'ds-tag', current.plan === 'free' ? 'UPGRADE ›' : 'MANAGE ›'));
    plan.children[1].append(el('b', '', 'Subscription'), el('small', '', current.plan === 'free' ? 'You are on the Free plan. See what Plus adds.' : `You are on ${PLANS[current.plan].name}.`));
  };
  sync(state);
  bindToNode(page, sync);
  page.append(backLink(), hero, tiles, plan, settings, account);
  return page;
}
