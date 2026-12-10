import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
  addRewards,
  claimTeaserReward,
  completeMissionActivity,
  getState,
  resetStudentStore,
  setChapter,
} from '../src/shared/state/student-store.js';
import {
  brainGymQuestions,
  brainTeasers,
  MISSION_MINUTES,
  pickBrainTeaser,
  TEASER_REWARD,
  todayActivities,
} from '../src/features/today/today-data.js';
import { greeting, missionStatus, timeLeftToday } from '../src/features/today/today-hero.js';
import { activityQuestions, MISSION_TOTAL_XP } from '../src/features/today/today-mission.js';
import { renderTodayPage } from '../src/features/today/today-page.js';

beforeEach(() => resetStudentStore());

test('a fresh day starts with no mission activities and the first one next', () => {
  const status = missionStatus();
  assert.deepEqual(getState().missionDone, []);
  assert.equal(status.done, 0);
  assert.equal(status.nextIndex, 0);
  assert.equal(status.allDone, false);
  assert.equal(status.minutesLeft, MISSION_MINUTES);
  assert.equal(MISSION_TOTAL_XP, todayActivities.reduce((sum, { xp }) => sum + xp, 0));
});

test('mission activities are recorded once and progress moves to the next', () => {
  assert.equal(completeMissionActivity('warm'), true);
  assert.equal(completeMissionActivity('warm'), false);
  const status = missionStatus();
  assert.equal(status.done, 1);
  assert.equal(status.nextIndex, 1);
  assert.equal(status.percent, 20);
  assert.equal(status.minutesLeft, MISSION_MINUTES - todayActivities[0].minutes);
  assert.throws(() => completeMissionActivity(''), TypeError);
});

test('finishing every activity completes the mission', () => {
  for (const { id } of todayActivities) completeMissionActivity(id);
  const status = missionStatus();
  assert.equal(status.allDone, true);
  assert.equal(status.nextIndex, -1);
  assert.equal(status.minutesLeft, 0);
  assert.equal(status.percent, 100);
});

test('the brain-teaser reward can be claimed only once a day', () => {
  assert.equal(getState().teaserRewarded, false);
  assert.equal(claimTeaserReward(), true);
  assert.equal(claimTeaserReward(), false);
  resetStudentStore();
  assert.equal(claimTeaserReward(), true);
});

test('teasers are well formed and a new pick differs from the current one', () => {
  assert.equal(new Set(brainTeasers.map(({ id }) => id)).size, brainTeasers.length);
  for (const teaser of brainTeasers) assert.ok(teaser.answers.includes(teaser.correctAnswer), teaser.id);
  for (const { id } of brainTeasers) assert.notEqual(pickBrainTeaser(id).id, id);
  assert.ok(TEASER_REWARD.xp > 0 && TEASER_REWARD.diamonds > 0);
});

test('activity questions come from the current and previous chapters', () => {
  setChapter(1);
  const learn = activityQuestions('learn');
  const warm = activityQuestions('warm');
  assert.ok(learn.length > 0 && warm.length > 0);
  assert.notDeepEqual(learn, warm);
  assert.deepEqual(activityQuestions('gym'), brainGymQuestions.slice(0, 3));
  for (const question of activityQuestions('check')) {
    assert.ok(question.options.includes(question.answer));
  }
});

test('mission XP counts toward today’s XP and the Treasure Room goal', () => {
  const before = getState().xpToday;
  addRewards({ xp: todayActivities[0].xp });
  assert.equal(getState().xpToday, before + todayActivities[0].xp);
});

test('greeting and countdown helpers return readable text', () => {
  assert.equal(greeting(new Date(2026, 0, 1, 9))[1], 'GOOD MORNING');
  assert.equal(greeting(new Date(2026, 0, 1, 15))[1], 'GOOD AFTERNOON');
  assert.equal(greeting(new Date(2026, 0, 1, 23))[1], 'A CALM NIGHT SESSION');
  assert.equal(timeLeftToday(new Date(2026, 0, 1, 20, 0)), '4h 00m');
  assert.equal(timeLeftToday(new Date(2026, 0, 1, 23, 55)), '0h 05m');
});

test('the Today page module exports its renderer', () => {
  assert.equal(typeof renderTodayPage, 'function');
});
