import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nextSticker,
  stickerCatalog,
  studentMock,
  todayMock,
} from '../src/features/today/today-data.js';

test('Today mock data includes the student identity, streak and daily XP goal', () => {
  assert.equal(studentMock.classLabel, 'Class 6');
  assert.equal(studentMock.streak, 7);
  assert.equal(todayMock.xpTarget, 100);
  assert.ok(todayMock.xpEarned < todayMock.xpTarget);
});

test('sticker catalog has unique ids and awards the first missing sticker', () => {
  assert.equal(new Set(stickerCatalog.map(({ id }) => id)).size, stickerCatalog.length);
  assert.equal(nextSticker([]).id, stickerCatalog[0].id);
  assert.equal(nextSticker([stickerCatalog[0].id]).id, stickerCatalog[1].id);
  assert.equal(nextSticker(stickerCatalog.map(({ id }) => id)), null);
});
