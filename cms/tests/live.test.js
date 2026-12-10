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

test('titles and summaries are used when the server sends them', () => {
  const [c] = Live.mapConcepts([item('k1', 'syn-a', 'draft', { title_en: 'Rational numbers', summary_en: 'p/q' })], NOW);
  assert.equal(c.n, 'Rational numbers');
  assert.equal(c.ds, 'p/q');
  assert.equal(c.id, 'syn-a');
});

const opt = (text, ok) => ({ id: text, order_no: 1, text, is_correct: ok });
const q = n => ({ id: 'q' + n, order_no: n, prompt: 'Is 3 < 7/2?', explanation: 'x', options: [opt('Yes', true), opt('No', false)] });
const FULL = {
  title_en: 'Rational numbers', summary_en: 'p/q',
  video: { provider: 'youtube', external_id: 'abc', duration_s: 300 },
  key_points: [1, 2, 3].map(n => ({ order_no: n, text: 'point ' + n })),
  questions: [1, 2, 3, 4, 5].map(q),
};

test('readiness mirrors the publish rules', () => {
  assert.ok(Live.readiness(FULL).every(r => r.ok));
  const bad = Live.readiness({ ...FULL, video: null, key_points: [], questions: [q(1), { ...q(2), options: [opt('a', true), opt('b', true)] }] });
  assert.deepEqual(bad.map(r => r.ok), [true, false, false, false, false]);
  assert.ok(Live.readiness({}).every(r => !r.ok));
});

test('preview escapes lesson text and marks the correct option', () => {
  const html = Live.previewHtml({ ...FULL, title_en: '<img src=x onerror=alert(1)>' });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('Is 3 &lt; 7/2?'), 'maths is escaped, not stripped');
  assert.ok(html.includes('✓ Yes <small>(correct)</small>'));
  assert.ok(html.includes('https://www.youtube.com/watch?v=abc'));
});

test('preview says plainly when the server sends no lesson content', () => {
  assert.equal(Live.hasContentFields({ id: 'k', code: 'syn' }), false);
  assert.match(Live.previewHtml({ id: 'k', code: 'syn' }), /does not send lesson content/);
});

test('every CMS page loads config.js, then api.js, then live.js', () => {
  for (const page of ['index.html', 'auth.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'frontend', page), 'utf8');
    const at = f => html.indexOf('<script src="js/' + f + '"></script>');
    assert.ok(at('config.js') > -1 && at('config.js') < at('api.js'), page + ': config.js before api.js');
    if (page === 'index.html') assert.ok(at('api.js') < at('live.js'), 'api.js before live.js');
  }
});

test('config.js is git-ignored', () => {
  const ignore = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
  assert.match(ignore, /^frontend\/js\/config\.js$/m);
});

test('a REPLACE_ME video (any case) is not ready, matching the backend publish check', () => {
  for (const id of ['REPLACE_ME', 'replace_me', ' Replace_Me ']) {
    const checks = Live.readiness({ ...FULL, video: { provider: 'youtube', external_id: id } });
    assert.equal(checks.find(r => r.label === 'Video').ok, false, id);
    assert.equal(Live.isPlaceholderVideo({ external_id: id }), true);
  }
  assert.equal(Live.readiness({ ...FULL, video: { provider: 'youtube', external_id: 'REPLACE_ME_2' } })
    .find(r => r.label === 'Video').ok, true);
  const html = Live.previewHtml({ ...FULL, video: { provider: 'youtube', external_id: 'REPLACE_ME' } });
  assert.match(html, /Placeholder video id/);
  assert.ok(!html.includes('youtube.com/watch'), 'no link to a placeholder');
});

test('staff and student tables escape server text and show only minimal fields', () => {
  const staff = Live.staffTableHtml([{ id: 's1', full_name: '<b onclick=x>Ada</b>', roles: ['content_editor', '<i>'], created_at: '2026-12-01T09:00:00Z', email: 'leak@example.test' }]);
  assert.ok(!staff.includes('<b onclick') && staff.includes('&lt;b onclick=x&gt;Ada'));
  assert.ok(staff.includes('Content editor') && staff.includes('&lt;i&gt;'));
  assert.ok(!staff.includes('leak@example.test'), 'fields the view does not ask for are never shown');
  assert.ok(staff.includes('2026-12-01'));
  const students = Live.studentsTableHtml([{ id: 'x', display_name: 'Demo <script>', board: 'CBSE', grade: 8, status: 'pending_consent', created_at: '2026-12-01T09:00:00Z' }], true);
  assert.ok(!students.includes('<script>') && students.includes('Demo &lt;script&gt;'));
  assert.ok(students.includes('Pending consent') && students.includes('data-live-more'));
  assert.ok(!/View contact|data-sc|data-ct|Invite/.test(staff + students), 'no contact or invite actions');
  assert.match(Live.studentsTableHtml([], false), /No students yet/);
  assert.match(Live.staffTableHtml([]), /provision_staff/);
});

test('live mode keeps every demo-mode view and dock: workspaces.js only hands over to decorate', () => {
  const ws = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'js', 'workspaces.js'), 'utf8');
  assert.match(ws, /if\(live&&DinsiiLive\.decorate\)DinsiiLive\.decorate\(\{V,V2,role,demo,kpi\}\);/);
  assert.ok(!/LV=\[|SAV=\[|NAV\.forEach\(g=>\{g\[1\]=g\[1\]\.filter/.test(ws), 'no live-mode filtering of views or dock icons');
});

test('index.html is the approved demo layout plus the live script tags and boot', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
  assert.ok(!html.includes('data-pv'), 'review queue rows keep the demo-mode buttons only');
  assert.match(html, /DinsiiLive\.boot\(\)\.then\(ok=>\{if\(ok&&WS\.install\(\)\)render\(\)\}\)/);
});

const DEMO = '<span class="bd rev">Demo data</span>';
const kpi = (l, v, sub) => `<div class="cd ws-k"><div class="eb">${l}</div><b>${v}</b><small>${sub || ''}</small></div>`;
const SA_DASH = '<h2>Good evening, Raihan.</h2>' + kpi('Students', 48, 'all batches') + kpi('Admins / mentors', 5, '4 active') +
  kpi('Content managers', 2, 'in Staff') + kpi('Active batches', 4, '') + kpi('Present today', 30, '70% of marked') +
  kpi('Absent today', 9, '3 not marked') + kpi('Attendance', '77%', 'present ÷ marked') + kpi('Learning progress', '64%', '5 improving');

test('Platform Overview: live people counts, Demo data badge on the cards with no backend', () => {
  const html = Live.liveSaDash(SA_DASH, { students: 12, mentors: 0, content: 3 }, DEMO, 'Asha');
  assert.ok(html.includes('Good evening, Asha.'));
  assert.ok(html.includes(kpi('Students', 12, 'live · all students')));
  assert.ok(html.includes(kpi('Admins / mentors', 0, 'live · from Staff')));
  assert.ok(html.includes(kpi('Content managers', 3, 'live · from Staff')));
  assert.ok(html.includes(kpi('Active batches', 4, DEMO)), 'demo value kept, badge added');
  assert.ok(html.includes(kpi('Attendance', '77%', 'present ÷ marked ' + DEMO)));
  assert.ok(html.includes(kpi('Learning progress', '64%', '5 improving ' + DEMO)));
  assert.ok(!html.includes('>48<') && !html.includes('Raihan'), 'no demo people figures left');
  assert.ok(Live.liveSaDash(SA_DASH, null, DEMO, '').includes(kpi('Students', '…', 'live · all students')), 'loading');
  assert.ok(Live.liveSaDash(SA_DASH, false, DEMO, '').includes(kpi('Students', '—', 'could not load · all students')), 'failed');
});

test('people counts: mentors and org admins, content editors and publishers', () => {
  const staff = [{ roles: ['super_admin'] }, { roles: ['content_publisher'] }, { roles: ['content_editor'] },
    { roles: ['content_editor'] }, { roles: ['mentor'] }, { roles: ['org_admin', 'mentor'] }];
  assert.deepEqual(Live.peopleCounts(staff, 12), { students: 12, mentors: 2, content: 3 });
  assert.deepEqual(Live.peopleCounts(null, 0), { students: 0, mentors: 0, content: 0 });
});

test('recent content activity comes from the live concept list, newest first, escaped', () => {
  const now = Date.parse('2026-12-10T17:00:00Z');
  const rows = Live.activityFeed([
    { code: 'c1', title_en: 'Closure', status: 'published', updated_at: '2026-12-10T16:50:00Z' },
    { code: 'c2', title_en: '<b>Number line</b>', status: 'in_review', updated_at: '2026-12-10T16:58:00Z' },
    { code: 'c3', status: 'approved', updated_at: '2026-12-10T14:00:00Z' },
    { code: 'c4', title_en: 'Old', status: 'archived', updated_at: '2026-12-10T16:59:00Z' },
  ], now, 5);
  assert.deepEqual(rows, [
    ['bNumber line/b', 'submitted for review', '2m ago'],
    ['Closure', 'published', '10m ago'],
    ['c3', 'approved', '3h ago'],
  ]);
  assert.equal(Live.activityFeed([], now).length, 1, 'never blank');
});

test('views without a backend get the Demo data badge once, after their description', () => {
  const view = '<div class="eb">Content management</div><h2>Media Library</h2><p class="lead" style="margin:10px 0 12px">Videos and images.</p><div class="tn"></div>';
  const marked = Live.markDemo(view, DEMO);
  assert.ok(marked.includes('Videos and images. ' + DEMO + '</p>'));
  assert.equal(Live.markDemo(marked, DEMO), marked, 'not twice');
});

test('decorate: super admin keeps every view; live ones replaced, the rest badged', () => {
  global.ph = (g, t, d) => `<div class="eb">${g}</div><h2>${t}</h2><p class="lead">${d}</p>`;
  const V = {
    dashboard: () => 'dash', curriculum: () => '<p class="lead">Click a concept to open it · sample data</p><h3 style="x">Browse by board</h3>',
    reviews: () => '<p class="lead">Queue</p>', media: () => '<p class="lead">Media.</p>', audit: () => '<p class="lead">Audit.</p>',
    staff: () => '<button class="bt o" data-v="dashboard" style="margin:0 0 18px">← Back to dashboard</button><p class="lead">demo staff</p>',
    allstu: () => '<p class="lead">demo students</p>',
  };
  const V2 = { saDash: () => SA_DASH, cmDash: () => 'Good day, Ananya. awaiting a super admin' };
  Live.decorate({ V, V2, role: 'sa', demo: DEMO });
  try {
    assert.equal(V.dashboard(), 'dash');
    assert.equal(V.reviews(), '<p class="lead">Queue</p>', 'review queue is live: no badge');
    assert.ok(V.media().includes(DEMO) && V.audit().includes(DEMO));
    assert.ok(V.curriculum().includes('· live data') && V.curriculum().includes('Browse by board ' + DEMO));
    const staff = V.staff();
    assert.ok(staff.startsWith('<button class="bt o" data-v="dashboard"'), 'Back to dashboard kept');
    assert.ok(staff.includes('id="live-people"') && !staff.includes('demo staff') && !staff.includes(DEMO));
    assert.ok(V.allstu().includes('id="live-people"') && !V.allstu().includes('Back to dashboard'));
    assert.ok(V2.saDash().includes(kpi('Students', '…', 'live · all students')));
    assert.ok(V2.cmDash().includes('awaiting a publisher'));
  } finally { delete global.ph; }
});

test('decorate: admin / mentor keeps the demo views, all badged, none replaced', () => {
  const V = { dashboard: () => '<p class="lead">My batch</p>' + DEMO, mystu: () => '<p class="lead">Mine</p>', parents: () => '<p class="lead">P</p>' };
  const V2 = { saDash: () => 'sa', cmDash: () => 'cm', mnDash: () => 'mn' };
  Live.decorate({ V, V2, role: 'mn', demo: DEMO });
  assert.equal(V.dashboard(), '<p class="lead">My batch</p>' + DEMO);
  assert.ok(V.mystu().includes(DEMO) && V.parents().includes(DEMO));
  assert.equal(V2.saDash(), 'sa');
});
