import assert from 'node:assert/strict';
import test from 'node:test';
import {
  brainTeasers,
  getRandomBrainTeaser,
  studentMock,
  subjectOptions,
  todayMock,
} from '../src/features/today/today-data.js';

test('Today mock data includes the student mission, rewards, streak, and subjects', () => {
  assert.equal(studentMock.classLabel, 'Class 6');
  assert.equal(todayMock.totalActivities, 5);
  assert.equal(todayMock.xpTarget, 100);
  assert.equal(studentMock.streak, 7);
  assert.equal(subjectOptions.length, 4);
});

test('each brain teaser has a valid answer and random selection can exclude the current question', () => {
  for (const teaser of brainTeasers) {
    assert.ok(teaser.answers.includes(teaser.correctAnswer));
    assert.notEqual(getRandomBrainTeaser(teaser.id, () => 0).id, teaser.id);
  }
});
