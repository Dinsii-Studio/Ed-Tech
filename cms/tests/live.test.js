'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Live = require('../frontend/js/live.js');

const NOW = Date.parse('2026-12-09T12:00:00Z');
const place = (order, subject = 'Mathematics') => ({
  chapter_id: 'ch-' + order, chapter_order: order, position: 1, chapter_status: 'published',
  board: 'CBSE', grade: 8, subject_code: 'maths', subject_name: subject,
});
const item = (id, code, status, extra = {}) => Object.assign({
  id, code, difficulty: 2, est_minutes: 10, status, organization_id: null,
  updated_at: '2026-12-09T10:00:00Z', placements: [place(1)], prerequisite_ids: [],
}, extra);

test('maps API concepts into the CMS shape', () => {
  const [a, b] = Live.mapConcepts([
    item('k1', 'syn-a', 'published'),
    item('k2', 'syn-b', 'in_review', { prerequisite_ids: ['k1', 'unknown'], placements: [place(1), place(4)] }),
  ], NOW);
  assert.deepEqual([a.id, a.n, a.st, a.d, a.m, a.s], ['syn-a', 'syn-a', 'pub', 2, 10, 'Mathematics']);
  assert.equal(a.u, '2h ago');
  assert.deepEqual(b.ch, ['CBSE · Class 8 · Mathematics · Ch 1', 'CBSE · Class 8 · Mathematics · Ch 4']);
  assert.deepEqual(b.pre, [0]);
  assert.equal(b.apiId, 'k2');
  assert.deepEqual(b.kp, []);
});

test('archived concepts are hidden and approved ones are labelled', () => {
  const mapped = Live.mapConcepts([
    item('k1', 'syn-a', 'archived'),
    item('k2', 'syn-b', 'approved'),
    item('k3', 'syn-c', 'draft', { placements: [] }),
  ], NOW);
  assert.deepEqual(mapped.map(c => [c.n, c.st]), [['syn-b', 'rev'], ['syn-c', 'dr']]);
  assert.match(mapped[0].u, /^Approved · /);
  assert.equal(mapped[1].s, 'Unlinked');
  assert.deepEqual(mapped.map(c => c.i), [0, 1]);
});

test('server text cannot inject markup', () => {
  const [c] = Live.mapConcepts([item('k1', '<img src=x onerror=alert(1)>', 'draft',
    { placements: [place(1, '<b>"Maths"</b>')] })], NOW);
  for (const value of [c.id, c.n, c.s, ...c.ch]) assert.doesNotMatch(value, /[<>"'`&]/);
});

test('review queue holds in_review and approved concepts only', () => {
  const mapped = Live.mapConcepts([
    item('k1', 'syn-a', 'in_review'), item('k2', 'syn-b', 'approved'),
    item('k3', 'syn-c', 'draft'), item('k4', 'syn-d', 'published'),
  ], NOW);
  const queue = Live.reviewQueue(mapped);
  assert.deepEqual(queue.map(q => [q.id, q.apiId, q.apiStatus]), [[1, 'k1', 'in_review'], [2, 'k2', 'approved']]);
});

test('publishing goes through approval', () => {
  assert.deepEqual(Live.publishPlan('in_review'), ['approve', 'publish']);
  assert.deepEqual(Live.publishPlan('approved'), ['publish']);
  assert.deepEqual(Live.publishPlan('draft'), []);
  assert.deepEqual(Live.publishPlan('published'), []);
});

test('no secrets or database URLs in the frontend', () => {
  const dir = path.join(__dirname, '..', 'frontend');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|html)$/.test(e.name) && e.name !== 'config.js') files.push(p);
    }
  })(dir);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /postgres(ql)?:\/\//i, f);
    assert.doesNotMatch(text, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, f + ' contains a JWT');
    assert.doesNotMatch(text, /sb_secret_|service_role_key\s*[:=]\s*['"][^'"]+/i, f);
  }
});
