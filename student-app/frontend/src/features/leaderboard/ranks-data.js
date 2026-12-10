/** Mock league players. Simulated classmates, not real accounts. */
export const leaguePlayers = [
  { id: 'p1', name: 'Diya', avatar: '🦄', weekly: 612, total: 2310, friend: true },
  { id: 'p2', name: 'Kabir', avatar: '🤖', weekly: 540, total: 2105, friend: false },
  { id: 'p3', name: 'Meera', avatar: '🦉', weekly: 498, total: 1890, friend: false },
  { id: 'p4', name: 'Rohan', avatar: '🐉', weekly: 455, total: 1720, friend: true },
  { id: 'p5', name: 'Ananya', avatar: '🐬', weekly: 410, total: 1580, friend: false },
  { id: 'p6', name: 'Vihaan', avatar: '🦖', weekly: 372, total: 1450, friend: false },
  { id: 'p7', name: 'Ishita', avatar: '🐙', weekly: 330, total: 1330, friend: true },
  { id: 'p8', name: 'Arjun', avatar: '👽', weekly: 296, total: 1050, friend: true },
  { id: 'p9', name: 'Saanvi', avatar: '🦜', weekly: 251, total: 930, friend: false },
  { id: 'p10', name: 'Reyansh', avatar: '🐒', weekly: 205, total: 810, friend: false },
  { id: 'p11', name: 'Kiara', avatar: '🐦', weekly: 160, total: 690, friend: true },
  { id: 'p12', name: 'Advik', avatar: '🦀', weekly: 118, total: 560, friend: false },
];

export const leagues = ['🥉', '🥈', '🥇', '💠', '🔮', '💎'];
export const CURRENT_LEAGUE = 2;
export const CURRENT_LEAGUE_NAME = 'Gold League';
export const PROMOTE_COUNT = 5;
export const DEMOTE_COUNT = 3;
export const MY_WEEKLY_BASE = 300;

/** The signed-in student as a standings row (weekly XP is sample base + today's XP). */
export function studentEntry(state) {
  return { id: 'me', name: 'You', avatar: state.avatar, weekly: MY_WEEKLY_BASE + state.xpToday, total: state.xp };
}

/** Sorted standings for a tab: 'league' (weekly), 'friends' (weekly), 'all' (total). */
export function standings(tab, me, players = leaguePlayers) {
  const pool = tab === 'friends' ? players.filter((player) => player.friend) : players;
  const score = (player) => (tab === 'all' ? player.total : player.weekly);
  return [...pool.map((player) => ({ ...player, score: score(player) })), { ...me, me: true, score: score(me) }]
    .sort((a, b) => b.score - a.score || (a.me ? -1 : b.me ? 1 : 0));
}

export function daysUntilReset(now = new Date()) {
  const day = now.getDay();
  return ((8 - day) % 7) || 7;
}
