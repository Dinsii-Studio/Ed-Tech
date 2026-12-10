import assert from 'node:assert/strict';
import test from 'node:test';
import { appRoutes, parentPages, resolveRoute, studentPages } from '../src/app/routes.js';

test('student shell preserves its pages and includes the six-tab dashboard shop route', () => {
  assert.deepEqual(studentPages.map(({ label }) => label), [
    'Today',
    'Learn',
    'Cognitive',
    'Ranks',
    'Progress',
    'Shop',
    'Profile',
    'Subscription',
  ]);
  assert.equal(new Set(studentPages.map(({ path }) => path)).size, studentPages.length);
});

test('parent shell has separate routes from student pages', () => {
  assert.deepEqual(parentPages.map(({ label }) => label), [
    'Overview',
    'Children',
    'Progress',
    'Subscription',
  ]);
  assert.ok(parentPages.every(({ path }) => path.startsWith('/parent/')));
});

test('router resolves home, known pages, and unknown paths', () => {
  assert.equal(resolveRoute('/').path, '/');
  assert.equal(resolveRoute('/student/today').audience, 'student');
  assert.equal(resolveRoute('/parent/overview').audience, 'parent');
  assert.equal(resolveRoute('/not-a-route').path, '*');
  assert.equal(resolveRoute('/not-a-route', []), null);
});

test('all route paths are unique', () => {
  const paths = appRoutes.map(({ path }) => path);
  assert.equal(new Set(paths).size, paths.length);
});
