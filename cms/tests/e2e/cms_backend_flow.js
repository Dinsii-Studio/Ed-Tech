/* End-to-end data flow: the CMS's own API client against a running FastAPI.
 *
 * Start the backend's local stack first (Ed-Tech_Backend/tests/e2e/local_stack.py);
 * it writes a tokens file for synthetic users. Then:
 *     node tests/e2e/cms_backend_flow.js <tokens.json>
 *
 * The main student/parent app is not available, so its reads are made here with the
 * same HTTP contract (GET /curriculum/...) using a synthetic student's token.
 * Exits non-zero on the first failed check.
 */
'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const Api = require('../../frontend/js/api.js');

const stack = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const W = stack.world;
const results = [];

function storageWith(token) {
  const data = new Map([[Api.SESSION_KEY, JSON.stringify({ access_token: token, expires_at: Date.now() + 3_000_000 })]]);
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
}

function cmsAs(user) {
  return Api.createClient({
    // supabaseUrl/anon key are placeholders: the tokens are pre-issued, so no Supabase call is made.
    config: { mode: 'live', apiBaseUrl: stack.api, supabaseUrl: 'https://local-e2e.supabase.co', supabaseAnonKey: 'unused' },
    storage: storageWith(stack.tokens[user]),
  });
}

async function raw(path, { token, method = 'GET', body, headers = {} } = {}) {
  const h = Object.assign({}, headers);
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(stack.api + '/api/v1' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch (_) {}
  return { status: r.status, body: json, headers: r.headers };
}

async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name + ' :: ' + (e && e.message)]); }
}

(async () => {
  const editor = cmsAs('editor'), publisher = cmsAs('publisher');
  const studentToken = stack.tokens.child_a_user;
  let cmsConcepts = [];

  await check('1. CMS requests concepts from FastAPI (GET /cms/concepts, editor)', async () => {
    cmsConcepts = await editor.listAllConcepts();
    assert.ok(cmsConcepts.length >= 4);
    assert.ok(cmsConcepts.some(c => c.id === W.k_draft && c.status === 'draft'));
  });

  await check('2-3. FastAPI returns the seeded DB rows with placements (RLS: staff see drafts)', async () => {
    const pub = cmsConcepts.find(c => c.id === W.k_pub);
    assert.equal(pub.code, 'syn-concept-pub');
    assert.deepEqual(new Set(pub.placements.map(p => p.chapter_id)), new Set([W.ch_pub, W.ch_draft]));
  });

  await check('CMS role is derived from the server (/me) — editor → ce, cannot publish', async () => {
    const me = await editor.me();
    assert.equal(Api.cmsRoleFromMe(me), 'ce');
    assert.equal(Api.canPublishFromMe(me), false);
  });

  let studentView;
  await check('4-5. Main-app contract read (student): same records, published only', async () => {
    const r = await raw(`/curriculum/subjects/${W.subject_english}/chapters`, { token: studentToken });
    assert.equal(r.status, 200);
    studentView = r.body.chapters.flatMap(ch => ch.concepts);
    const byId = new Map(cmsConcepts.map(c => [c.id, c]));
    for (const k of studentView) {
      assert.equal(k.code, byId.get(k.id).code);
      assert.equal(k.difficulty, byId.get(k.id).difficulty);
      assert.equal(k.est_minutes, byId.get(k.id).est_minutes);
    }
    assert.ok(!studentView.some(k => k.id === W.k_draft));
  });

  await check('Workflow write: editor submits, publisher approves + publishes via the CMS client', async () => {
    assert.equal((await editor.transition(W.k_draft, 'submit')).to_status, 'in_review');
    await assert.rejects(editor.transition(W.k_draft, 'approve'), e => e.status === 403 && e.code === 'forbidden');
    assert.equal((await publisher.transition(W.k_draft, 'approve')).to_status, 'approved');
    assert.equal((await publisher.transition(W.k_draft, 'publish')).to_status, 'published');
  });

  await check('Published change reaches the main-app contract read', async () => {
    const r = await raw(`/curriculum/subjects/${W.subject_english}/chapters`, { token: studentToken });
    assert.ok(r.body.chapters.flatMap(ch => ch.concepts).some(k => k.id === W.k_draft));
  });

  await check('6a. Unauthorized: no token → 401 authentication_required', async () => {
    const r = await raw('/cms/concepts');
    assert.equal(r.status, 401); assert.equal(r.body.error.code, 'authentication_required');
  });
  await check('6b. Unauthorized: tampered token → 401 invalid_token', async () => {
    const t = stack.tokens.editor; const bad = t.slice(0, -4) + (t.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    const r = await raw('/cms/concepts', { token: bad });
    assert.equal(r.status, 401); assert.equal(r.body.error.code, 'invalid_token');
  });
  await check('6c. Forbidden: parent and student cannot use the CMS (403)', async () => {
    for (const who of ['parent_a', 'child_a_user']) {
      const r = await raw('/cms/concepts', { token: stack.tokens[who] });
      assert.equal(r.status, 403, who);
    }
    const parent = cmsAs('parent_a');
    assert.equal(Api.cmsRoleFromMe(await parent.me()), null);
  });
  await check('6d. Four-eyes: submitter cannot approve own submission (403 approver_is_author)', async () => {
    await publisher.transition(W.k_pub2, 'archive');
    await publisher.transition(W.k_pub2, 'restore');
    await publisher.transition(W.k_pub2, 'submit');
    await assert.rejects(publisher.transition(W.k_pub2, 'approve'), e => e.code === 'approver_is_author');
  });

  await check('7a. Invalid: unknown action → 422 validation_error', async () => {
    const r = await raw(`/cms/content/concepts/${W.k_pub}/transitions`, { token: stack.tokens.publisher, method: 'POST', body: { action: 'force' } });
    assert.equal(r.status, 422); assert.equal(r.body.error.code, 'validation_error');
  });
  await check('7b. Invalid: reject without note → 422', async () => {
    const r = await raw(`/cms/content/concepts/${W.k_pub2}/transitions`, { token: stack.tokens.super_admin, method: 'POST', body: { action: 'reject' } });
    assert.equal(r.status, 422);
  });
  await check('7c. Invalid: bad UUID → 422; unknown concept → 404', async () => {
    assert.equal((await raw('/cms/concepts/not-a-uuid', { token: stack.tokens.editor })).status, 422);
    assert.equal((await raw('/cms/concepts/00000000-0000-4000-8000-000000000000', { token: stack.tokens.editor })).status, 404);
  });
  await check('8. State constraint: publishing a draft skips review → 409 invalid_transition', async () => {
    await assert.rejects(publisher.transition(W.k_pub2, 'publish'), e => e.status === 409 && e.code === 'invalid_transition');
  });

  await check('People: super admin lists staff (roles, no contacts) via the CMS client', async () => {
    const admin = cmsAs('super_admin');
    assert.equal(Api.cmsRoleFromMe(await admin.me()), 'sa');
    const staff = (await admin.listStaff()).items;
    const byId = new Map(staff.map(s => [s.id, s]));
    assert.deepEqual(byId.get(W.editor).roles, ['content_editor']);
    assert.deepEqual(byId.get(W.publisher).roles, ['content_publisher']);
    assert.ok(!byId.has(W.parent_a) && !byId.has(W.child_a_user));
    assert.ok(staff.every(s => Object.keys(s).sort().join() === 'created_at,full_name,id,roles'));
  });

  await check('People: super admin pages through all students (minimal fields)', async () => {
    const admin = cmsAs('super_admin');
    const seen = [];
    let after = null;
    for (let i = 0; i < 20; i++) {
      const page = await admin.listStudents({ after, limit: 2 });
      for (const s of page.items) {
        assert.equal(Object.keys(s).sort().join(), 'board,created_at,display_name,grade,id,status');
        seen.push(s.id);
      }
      after = page.next_cursor;
      if (!after) break;
    }
    assert.equal(new Set(seen).size, seen.length);
    for (const id of [W.student_a, W.student_b, W.student_p]) assert.ok(seen.includes(id), id);
  });

  await check('People: staff and student lists are 403 for publisher, editor, parent and student', async () => {
    for (const who of ['publisher', 'editor', 'parent_a', 'child_a_user']) {
      for (const path of ['/cms/staff', '/cms/students']) {
        const r = await raw(path, { token: stack.tokens[who] });
        assert.equal(r.status, 403, who + ' ' + path);
      }
    }
    await assert.rejects(cmsAs('publisher').listStudents(), e => e.status === 403 && e.code === 'forbidden');
  });

  await check('CORS: CMS origin allowed, other origins not', async () => {
    const ok = await fetch(stack.api + '/api/v1/cms/concepts', { method: 'OPTIONS', headers: { Origin: 'http://127.0.0.1:8000', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8000');
    const bad = await fetch(stack.api + '/api/v1/cms/concepts', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });

  await check('Health and OpenAPI docs load', async () => {
    assert.equal((await fetch(stack.api + '/api/v1/health')).status, 200);
    assert.equal((await fetch(stack.api + '/api/v1/readyz')).status, 200);
    const spec = await (await fetch(stack.api + '/openapi.json')).json();
    for (const p of ['/api/v1/cms/concepts', '/api/v1/cms/content/{content_type}/{content_id}/transitions', '/api/v1/curriculum/reference', '/api/v1/cms/staff', '/api/v1/cms/students']) {
      assert.ok(spec.paths[p], p);
    }
    assert.equal((await fetch(stack.api + '/docs')).status, 200);
  });

  for (const [s, n] of results) console.log(s + '  ' + n);
  const failed = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
