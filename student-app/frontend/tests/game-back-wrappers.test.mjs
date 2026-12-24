import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('every full-page game wrapper uses the shared Back', async () => {
  for (const name of ['adaptive-training', 'addition', 'memory-sequence', 'mindfulness', 'schulte-table', 'cognitive-game']) {
    const source = await readFile(new URL(`../src/features/games/${name}-page.js`, import.meta.url), 'utf8');
    assert.match(source, /createGameBack\(/, name);
    assert.doesNotMatch(source, /cameFromApp|history\.back\(/, name);
  }
});
