/**
 * In-memory mock state for the student app.
 *
 * Simulated only: nothing here is sent to a server or persisted. Reloading the
 * page resets it. Pages read state with `getState()` and change it only through
 * the exported actions so the header, Today, Learn and Shop stay in sync.
 */
import { nextSticker, studentMock, todayMock } from '../../features/today/today-data.js';
import { journeySubjects } from '../../features/learn/journey-data.js';
import { mockSession } from '../../services/auth/mock-session.js';

export const XP_PER_LEVEL = 500;
export const JOURNEY_STEPS = 5;

export function levelFor(xp) {
  return Math.floor(xp / XP_PER_LEVEL) + 1;
}

export function levelProgress(xp) {
  return (xp % XP_PER_LEVEL) / XP_PER_LEVEL;
}

function createInitialState() {
  const journey = {};
  for (const subject of journeySubjects) {
    journey[subject.id] = subject.chapters.map((_, index) => (index === 0 ? subject.startStep : 0));
  }
  // Identity comes from the signed-in student's completed Get Details profile
  // (mock storage); the sample student is only a fallback.
  const profile = mockSession.studentAccount()?.profile ?? null;
  return {
    name: String(profile?.displayName ?? '').trim().slice(0, 20) || studentMock.name,
    classLabel: profile?.classLabel || studentMock.classLabel,
    avatar: profile?.avatar?.emoji || studentMock.avatar,
    xp: studentMock.xp,
    diamonds: studentMock.diamonds,
    streak: studentMock.streak,
    streakFreezes: 1,
    xpToday: todayMock.xpEarned,
    xpTarget: todayMock.xpTarget,
    subjectId: journeySubjects[0].id,
    chapterIndex: 0,
    journey,
    dailyChestClaimed: false,
    spinUsed: false,
    missionDone: [],
    teaserRewarded: false,
    stickers: [],
    plan: 'free',
    settings: { sound: true, calmMode: false, showBuddy: true },
    cart: {},
    orders: [],
  };
}

let state = createInitialState();
const listeners = new Set();

function emit(change) {
  for (const listener of [...listeners]) listener(state, change);
}

export function getState() {
  return state;
}

/** Subscribe to state changes. Returns an unsubscribe function. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Subscribe for as long as `node` stays in the document. */
export function bindToNode(node, listener) {
  const unsubscribe = subscribe((current, change) => {
    if (!node.isConnected) {
      unsubscribe();
      return;
    }
    listener(current, change);
  });
  return unsubscribe;
}

export function resetStudentStore() {
  state = createInitialState();
  emit({ type: 'reset' });
}

export function addRewards({ xp = 0, diamonds = 0, reason = '' } = {}) {
  if (!Number.isFinite(xp) || !Number.isFinite(diamonds) || xp < 0 || diamonds < 0) {
    throw new RangeError('Rewards must be non-negative numbers.');
  }
  const before = levelFor(state.xp);
  state = {
    ...state,
    xp: state.xp + xp,
    xpToday: state.xpToday + xp,
    diamonds: state.diamonds + diamonds,
  };
  const levelUp = levelFor(state.xp) > before;
  emit({ type: 'rewards', xp, diamonds, reason, levelUp });
  return { levelUp, level: levelFor(state.xp) };
}

export function spendDiamonds(amount) {
  if (!Number.isInteger(amount) || amount <= 0) throw new RangeError('Amount must be a positive integer.');
  if (amount > state.diamonds) return false;
  state = { ...state, diamonds: state.diamonds - amount };
  emit({ type: 'spend', diamonds: amount });
  return true;
}

export function getSubject(subjectId = state.subjectId) {
  return journeySubjects.find((subject) => subject.id === subjectId) ?? journeySubjects[0];
}

export function setSubject(subjectId) {
  if (!journeySubjects.some((subject) => subject.id === subjectId)) {
    throw new RangeError(`Unknown subject: ${subjectId}`);
  }
  const progress = state.journey[subjectId];
  const firstOpen = progress.findIndex((steps) => steps < JOURNEY_STEPS);
  state = { ...state, subjectId, chapterIndex: firstOpen < 0 ? 0 : firstOpen };
  emit({ type: 'subject', subjectId });
}

export function setChapter(chapterIndex) {
  const subject = getSubject();
  if (!Number.isInteger(chapterIndex) || chapterIndex < 0 || chapterIndex >= subject.chapters.length) {
    throw new RangeError('Chapter index is out of range.');
  }
  state = { ...state, chapterIndex };
  emit({ type: 'chapter', chapterIndex });
}

/** A chapter opens once the previous chapter is finished (the first is always open). */
export function isChapterUnlocked(chapterIndex, subjectId = state.subjectId) {
  if (chapterIndex === 0) return true;
  return state.journey[subjectId][chapterIndex - 1] >= JOURNEY_STEPS;
}

/** Marks the current step of a chapter complete. Returns the new step count. */
export function completeJourneyStep(chapterIndex, stepIndex, subjectId = state.subjectId) {
  const progress = [...state.journey[subjectId]];
  if (!isChapterUnlocked(chapterIndex, subjectId)) throw new Error('This chapter is locked.');
  if (stepIndex !== progress[chapterIndex]) throw new Error('Finish the earlier steps first.');
  progress[chapterIndex] += 1;
  state = { ...state, journey: { ...state.journey, [subjectId]: progress } };
  emit({ type: 'journey', subjectId, chapterIndex, steps: progress[chapterIndex] });
  return progress[chapterIndex];
}

export function subjectPercent(subjectId) {
  const progress = state.journey[subjectId];
  const done = progress.reduce((sum, steps) => sum + steps, 0);
  return Math.round(done / (progress.length * JOURNEY_STEPS) * 100);
}

/** Records a Today mission activity as finished. Returns false if it was already done. */
export function completeMissionActivity(activityId) {
  if (typeof activityId !== 'string' || !activityId) throw new TypeError('Activity id is required.');
  if (state.missionDone.includes(activityId)) return false;
  state = { ...state, missionDone: [...state.missionDone, activityId] };
  emit({ type: 'mission', activityId });
  return true;
}

/**
 * Marks today's brain-teaser reward as collected. Returns true only the first
 * time, so the caller pays the reward once a day however many teasers are solved.
 */
export function claimTeaserReward() {
  if (state.teaserRewarded) return false;
  state = { ...state, teaserRewarded: true };
  emit({ type: 'teaser' });
  return true;
}

/** The Treasure Room chest unlocks once today's XP goal is reached. */
export function isDailyChestReady(current = state) {
  return !current.dailyChestClaimed && current.xpToday >= current.xpTarget;
}

/**
 * Opens today's chest. Returns false if it is locked or already claimed,
 * otherwise `{ sticker }` with the sticker added to the album (or null if
 * the album is complete). XP and diamonds are added by the caller.
 */
export function claimDailyChest() {
  if (!isDailyChestReady()) return false;
  const sticker = nextSticker(state.stickers);
  state = {
    ...state,
    dailyChestClaimed: true,
    stickers: sticker ? [...state.stickers, sticker.id] : state.stickers,
  };
  emit({ type: 'chest', sticker });
  return { sticker };
}

export function markSpinUsed(prize) {
  if (state.spinUsed) return false;
  const next = { ...state, spinUsed: true };
  if (prize.kind === 'freeze') next.streakFreezes += 1;
  if (prize.kind === 'sticker') {
    const sticker = nextSticker(next.stickers);
    if (sticker) next.stickers = [...next.stickers, sticker.id];
  }
  state = next;
  emit({ type: 'spin', prize });
  return true;
}

export function setPlan(plan) {
  if (!['free', 'plus', 'family'].includes(plan)) throw new RangeError(`Unknown plan: ${plan}`);
  state = { ...state, plan };
  emit({ type: 'plan', plan });
}

export function updateSettings(patch) {
  state = { ...state, settings: { ...state.settings, ...patch } };
  emit({ type: 'settings', settings: state.settings });
}

export function setName(name) {
  const trimmed = String(name).trim().slice(0, 20);
  if (trimmed.length < 1) return;
  state = { ...state, name: trimmed };
  emit({ type: 'name', name: trimmed });
}

export function setCartQuantity(productId, quantity) {
  const cart = { ...state.cart };
  if (quantity <= 0) delete cart[productId];
  else cart[productId] = Math.min(20, Math.floor(quantity));
  state = { ...state, cart };
  emit({ type: 'cart', cart });
}

export function placeOrder(order) {
  state = { ...state, cart: {}, orders: [order, ...state.orders] };
  emit({ type: 'order', order });
}
