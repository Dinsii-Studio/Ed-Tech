import {
  CURRENT_LEAGUE,
  DEMOTE_COUNT,
  MY_WEEKLY_BASE,
  PROMOTE_COUNT,
  daysUntilReset,
  leagues,
  standings,
} from './ranks-data.js';
import { bindToNode, getState } from '../../shared/state/student-store.js';
import { button, el, progressBar, sfx, toast } from '../../shared/components/ui.js';

const TABS = [['league', 'League'], ['friends', 'Friends'], ['all', 'All time']];

function me(state) {
  return { id: 'me', name: 'You', avatar: state.avatar, weekly: MY_WEEKLY_BASE + state.xpToday, total: state.xp };
}

function avatar(emoji, size = '') {
  const node = el('span', `rank-avatar ${size}`.trim(), emoji);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export function renderRanksPage() {
  const page = el('section', 'ranks-page ds-page');
  page.setAttribute('aria-labelledby', 'ranks-title');
  let tab = 'league';
  const cheered = new Set();

  const draw = () => {
    const state = getState();
    const rows = standings(tab, me(state));
    const myIndex = rows.findIndex((row) => row.me);
    const mine = rows[myIndex];
    const isLeague = tab === 'league';

    const hero = el('div', 'ds-hero ranks-hero');
    const title = el('h1', '', isLeague ? 'Gold League' : tab === 'friends' ? 'Friends' : 'All time');
    title.id = 'ranks-title';
    const heroText = el('div');
    heroText.append(
      el('small', 'ds-eyebrow', 'LEADERBOARD'),
      title,
      el('p', '', isLeague ? `Weekly league · resets in ${daysUntilReset()} days` : tab === 'friends' ? 'Weekly XP · you and your friends' : 'Total XP you have earned'),
    );
    const shield = el('span', 'ranks-shield', isLeague ? '🥇' : tab === 'friends' ? '👥' : '🏆');
    shield.setAttribute('aria-hidden', 'true');
    const heroTop = el('div', 'ds-hero__top');
    heroTop.append(shield, heroText);
    hero.append(heroTop);
    if (isLeague) {
      const ladder = el('div', 'ranks-ladder');
      ladder.setAttribute('aria-label', 'League ladder');
      leagues.forEach((league, index) => ladder.append(el('i', index < CURRENT_LEAGUE ? 'is-done' : index === CURRENT_LEAGUE ? 'is-current' : '', league)));
      hero.append(ladder);
    }

    const tabs = el('div', 'ds-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Leaderboard range');
    for (const [id, label] of TABS) {
      const item = button(label, '', () => { if (tab !== id) { tab = id; sfx('tap'); draw(); } });
      item.setAttribute('aria-pressed', String(id === tab));
      tabs.append(item);
    }

    const stand = el('div', 'ds-card ranks-stand');
    const ahead = rows[myIndex - 1];
    const target = isLeague ? rows[PROMOTE_COUNT - 1] : ahead;
    const percent = !target || target.me ? 100 : Math.min(96, mine.score / target.score * 100);
    const standText = el('div', 'ranks-stand__text');
    standText.append(
      el('p', 'ranks-stand__rank', `#${myIndex + 1} `),
      progressBar(percent, 'Progress to next goal', 'ds-bar--gold'),
      el('p', 'ds-muted', ahead
        ? `⚡ ${(ahead.score - mine.score + 1).toLocaleString('en-IN')} XP to pass ${ahead.name}`
        : `👑 You lead by ${(mine.score - rows[1].score).toLocaleString('en-IN')} XP`),
    );
    standText.firstChild.append(el('small', '', `of ${rows.length} · ⚡ ${mine.score.toLocaleString('en-IN')} XP`));
    if (isLeague) {
      standText.append(el('p', `ranks-stand__zone ${myIndex < PROMOTE_COUNT ? 'is-up' : myIndex >= rows.length - DEMOTE_COUNT ? 'is-down' : ''}`, myIndex < PROMOTE_COUNT
        ? '🎉 You’re in the promotion zone!'
        : myIndex >= rows.length - DEMOTE_COUNT ? '⚠️ Demotion zone. Finish an activity to climb!' : `Reach the top ${PROMOTE_COUNT} to move up to Sapphire 💠`));
    }
    stand.append(avatar(state.avatar, 'rank-avatar--big'), standText);

    const podium = el('div', 'ranks-podium');
    podium.setAttribute('aria-label', 'Top three');
    for (const place of [1, 0, 2]) {
      const row = rows[place];
      if (!row) continue;
      const item = el('div', `ranks-podium__item is-${place + 1}${row.me ? ' is-me' : ''}`);
      if (place === 0) item.append(el('span', 'ranks-crown', '👑'));
      item.append(avatar(row.avatar, place === 0 ? 'rank-avatar--big' : ''), el('b', '', row.name), el('small', '', `⚡ ${row.score.toLocaleString('en-IN')}`), el('span', 'ranks-podium__block', String(place + 1)));
      podium.append(item);
    }

    const list = el('ol', 'ranks-list');
    list.setAttribute('aria-label', 'Standings');
    rows.forEach((row, index) => {
      if (index < 3) return;
      if (isLeague && index === PROMOTE_COUNT) list.append(el('li', 'ranks-zone is-up', '⬆ Top 5 move up'));
      if (isLeague && index === rows.length - DEMOTE_COUNT) list.append(el('li', 'ranks-zone is-down', '⬇ Demotion zone'));
      const item = el('li', `ranks-row${row.me ? ' is-me' : ''}`);
      const action = row.me
        ? el('span', 'ranks-row__you', 'YOU')
        : button(cheered.has(row.id) ? '👏' : 'Cheer', `ranks-row__cheer${cheered.has(row.id) ? ' is-done' : ''}`, (event) => {
          if (cheered.has(row.id)) return;
          cheered.add(row.id);
          sfx('coin');
          toast(`👏 You cheered ${row.name}! (demo, not sent)`);
          event.currentTarget.textContent = '👏';
          event.currentTarget.classList.add('is-done');
        });
      if (!row.me) action.setAttribute('aria-label', `Cheer ${row.name}`);
      item.append(el('b', 'ranks-row__rank', String(index + 1)), avatar(row.avatar), el('span', 'ranks-row__name', row.name), el('span', 'ranks-row__xp', `⚡ ${row.score.toLocaleString('en-IN')}`), action);
      list.append(item);
    });

    page.replaceChildren(hero, tabs, stand, podium, list, el('p', 'ds-note', 'Classmates and their XP are sample data. Earn XP from lessons, practice and chests to climb.'));
  };
  draw();
  bindToNode(page, (state, change) => { if (change.type === 'rewards') draw(); });
  return page;
}
