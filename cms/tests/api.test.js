'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Api = require('../frontend/js/api.js');

function memoryStorage() {
  const data = new Map();
  return {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
    data,
  };
}

function response(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
    headers: { get: k => headers[k.toLowerCase()] || null },
  };
}

const LIVE = {
  mode: 'live',
  apiBaseUrl: 'http://localhost:8000/',
  supabaseUrl: 'https://example-ref.supabase.co',
  supabaseAnonKey: 'public-anon-key',
};

function liveClient(handler, extra = {}) {
  const calls = [];
  const storage = extra.storage || memoryStorage();
  let unauthorized = 0;
  const client = Api.createClient({
    config: LIVE,
    storage,
    now: extra.now || (() => 1_000_000),
    onUnauthorized: () => unauthorized++,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return handler(url, init);
    },
  });
  return { client, calls, storage, unauthorized: () => unauthorized };
}

test('mode defaults to demo and live needs every public setting', () => {
  assert.equal(Api.resolveMode(undefined), 'demo');
  assert.equal(Api.resolveMode({ mode: 'something' }), 'demo');
  assert.equal(Api.resolveMode({ mode: 'mock' }), 'mock');
  assert.equal(Api.resolveMode(LIVE), 'live');
  assert.throws(() => Api.resolveMode({ mode: 'live', apiBaseUrl: 'http://x' }), /needs apiBaseUrl/);
});

// Synthetic, unsigned JWT-shaped strings: only the payload's role claim matters here.
function fakeJwt(payload) {
  const part = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return part({ alg: 'HS256', typ: 'JWT' }) + '.' + part(payload) + '.signature';
}

test('a secret key in config.js is refused in every mode', () => {
  const secretKey = 'sb_' + 'secret_' + 'synthetic-test-value';
  const serviceJwt = fakeJwt({ role: 'service_role', iss: 'supabase' });
  for (const mode of ['demo', 'mock', 'live', undefined]) {
    for (const key of [secretKey, serviceJwt]) {
      assert.throws(() => Api.resolveMode({ ...LIVE, mode, supabaseAnonKey: key }), /secret \(service-role\) key/);
      assert.throws(() => Api.createClient({ config: { ...LIVE, mode, supabaseAnonKey: key }, storage: memoryStorage() }), /secret/);
    }
  }
  // Public keys stay accepted: a publishable key and a legacy anon JWT.
  assert.equal(Api.resolveMode({ ...LIVE, supabaseAnonKey: 'sb_publishable_synthetic' }), 'live');
  assert.equal(Api.resolveMode({ ...LIVE, supabaseAnonKey: fakeJwt({ role: 'anon' }) }), 'live');
});

test('live mode refuses insecure or credential-bearing URLs', () => {
  assert.throws(() => Api.resolveMode({ ...LIVE, apiBaseUrl: 'http://api.example.test' }), /apiBaseUrl must use https/);
  assert.throws(() => Api.resolveMode({ ...LIVE, supabaseUrl: 'http://example-ref.supabase.co' }), /supabaseUrl must use https/);
  assert.throws(() => Api.resolveMode({ ...LIVE, apiBaseUrl: 'https://user:pw@api.example.test' }), /must not contain credentials/);
  assert.throws(() => Api.resolveMode({ ...LIVE, supabaseUrl: 'not a url' }), /not a valid URL/);
  assert.equal(Api.resolveMode({ ...LIVE, apiBaseUrl: 'http://127.0.0.1:8765' }), 'live');
  assert.equal(Api.resolveMode({ ...LIVE, apiBaseUrl: 'https://api.example.test' }), 'live');
});

test('the sign-in page fails closed on an invalid config instead of falling back to demo', () => {
  // Static check of frontend/auth.html: its inline script is not loadable in Node.
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'frontend', 'auth.html'), 'utf8');
  assert.match(html, /catch \(e\) \{ console\.error\(e\); CONFIG_ERROR = e; \}/);
  const submit = html.slice(html.indexOf('function handleSubmit'));
  assert.ok(submit.indexOf('if (CONFIG_ERROR) return;') > -1, 'handleSubmit must stop on a config error');
  assert.ok(submit.indexOf('if (CONFIG_ERROR) return;') < submit.indexOf('if (LIVE_AUTH)'), 'the config check must precede both sign-in paths');
});

test('demo mode never calls the network', async () => {
  let called = false;
  const client = Api.createClient({ config: {}, storage: memoryStorage(), fetch: async () => { called = true; } });
  await assert.rejects(client.me(), e => e.code === 'demo_mode');
  assert.equal(called, false);
});

test('sign-in uses the Supabase password grant with the anon key only', async () => {
  const { client, calls, storage } = liveClient(url =>
    url.includes('/auth/v1/token')
      ? response(200, { access_token: 'tok-1', refresh_token: 'ref-1', expires_in: 3600 })
      : response(200, {}));
  await client.signIn('editor@example.test', 'correct horse');
  assert.equal(calls[0].url, 'https://example-ref.supabase.co/auth/v1/token?grant_type=password');
  assert.equal(calls[0].init.headers.apikey, 'public-anon-key');
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'editor@example.test', password: 'correct horse' });
  const saved = JSON.parse(storage.getItem(Api.SESSION_KEY));
  assert.equal(saved.access_token, 'tok-1');
  assert.equal(saved.expires_at, 1_000_000 + 3600 * 1000);
});

test('failed sign-in gives one generic message', async () => {
  const { client } = liveClient(() => response(400, { error_description: 'Email not confirmed' }));
  await assert.rejects(client.signIn('a@b.co', 'x'.repeat(8)), e =>
    e.code === 'invalid_credentials' && e.message === 'Email or password is incorrect.');
});

test('API calls send the bearer token and a request id to /api/v1', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok', expires_at: 99_000_000 }));
  const { client, calls } = liveClient(() => response(200, { id: 'u1', roles: [] }), { storage });
  await client.me();
  assert.equal(calls[0].url, 'http://localhost:8000/api/v1/me');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.match(calls[0].init.headers['X-Request-ID'], /\S{8,}/);
  assert.equal(calls[0].init.credentials, 'omit');
});

test('no session: refuses before calling the API and signals unauthorized', async () => {
  const { client, calls, unauthorized } = liveClient(() => response(200, {}));
  await assert.rejects(client.me(), e => e.status === 401);
  assert.equal(calls.length, 0);
  assert.equal(unauthorized(), 1);
});

test('a 401 from the API clears the session', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok', expires_at: 99_000_000 }));
  const { client, unauthorized } = liveClient(
    () => response(401, { error: { code: 'invalid_token', message: 'The access token is invalid or has expired.' } }),
    { storage });
  await assert.rejects(client.me(), e => e.code === 'invalid_token');
  assert.equal(storage.getItem(Api.SESSION_KEY), null);
  assert.equal(unauthorized(), 1);
});

test('an expiring token is refreshed first', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r', expires_at: 1_000_000 + 30_000 }));
  const { client, calls } = liveClient(url =>
    url.includes('grant_type=refresh_token')
      ? response(200, { access_token: 'new', refresh_token: 'r2', expires_in: 3600 })
      : response(200, { roles: [] }), { storage });
  await client.me();
  assert.match(calls[0].url, /grant_type=refresh_token$/);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer new');
});

test('the error envelope keeps code, message and details', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok', expires_at: 99_000_000 }));
  const details = [{ check: 'linked_to_chapter', message: 'Link the concept to at least one chapter.' }];
  const { client } = liveClient(
    () => response(422, { error: { code: 'completeness_failed', message: 'The concept is not ready.', details } },
      { 'x-request-id': 'req-9' }), { storage });
  await assert.rejects(client.transition('id-1', 'submit'), e =>
    e.status === 422 && e.code === 'completeness_failed' && e.details[0].check === 'linked_to_chapter' && e.requestId === 'req-9');
});

test('network failures become a readable error', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok', expires_at: 99_000_000 }));
  const { client } = liveClient(() => { throw new TypeError('fetch failed'); }, { storage });
  await assert.rejects(client.me(), e => e.code === 'network_error');
});

test('listAllConcepts follows next_cursor', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok', expires_at: 99_000_000 }));
  const { client, calls } = liveClient(url =>
    url.includes('after=b')
      ? response(200, { items: [{ code: 'c' }], next_cursor: null })
      : response(200, { items: [{ code: 'a' }, { code: 'b' }], next_cursor: 'b' }), { storage });
  const items = await client.listAllConcepts();
  assert.deepEqual(items.map(i => i.code), ['a', 'b', 'c']);
  assert.equal(calls.length, 2);
});

test('CMS role comes only from server roles', () => {
  const me = roles => ({ roles: roles.map(role => ({ role, organization_id: 'o' })) });
  assert.equal(Api.cmsRoleFromMe(me(['super_admin'])), 'sa');
  assert.equal(Api.cmsRoleFromMe(me(['content_editor'])), 'ce');
  assert.equal(Api.cmsRoleFromMe(me(['content_publisher'])), 'ce');
  assert.equal(Api.cmsRoleFromMe(me(['mentor'])), 'mn');
  assert.equal(Api.cmsRoleFromMe(me(['org_admin'])), 'mn');
  assert.equal(Api.cmsRoleFromMe(me(['mentor', 'content_publisher'])), 'mn', 'mentor workspace wins over content');
  assert.equal(Api.cmsRoleFromMe(me(['mentor', 'super_admin'])), 'sa');
  assert.equal(Api.cmsRoleFromMe(me(['parent'])), null);
  assert.equal(Api.cmsRoleFromMe(me([])), null);
  assert.equal(Api.canPublishFromMe(me(['content_editor'])), false);
  assert.equal(Api.canPublishFromMe(me(['content_publisher'])), true);
});

/* ---------- mock mode follows the backend rules ---------- */

async function mockAs(email, server) {
  const client = Api.createClient({ config: { mode: 'mock' }, storage: memoryStorage(), mockServer: server });
  await client.signIn(email, 'password-123');
  return client;
}

test('mock: four-eyes, publisher-only actions, and audit', async () => {
  const server = Api.createMockServer();
  const editor = await mockAs('editor@example.test', server);
  const publisher = await mockAs('publisher@example.test', server);
  const admin = await mockAs('admin@example.test', server);
  const draft = (await editor.listAllConcepts()).find(c => c.code === 'syn-maths-identities');

  assert.equal((await editor.transition(draft.id, 'submit')).to_status, 'in_review');
  await assert.rejects(editor.transition(draft.id, 'approve'), e => e.code === 'forbidden');
  await publisher.transition(draft.id, 'reject', 'Needs a worked example');
  await publisher.transition(draft.id, 'submit');
  await assert.rejects(publisher.transition(draft.id, 'approve'), e => e.code === 'approver_is_author');
  await admin.transition(draft.id, 'approve');
  assert.equal((await admin.transition(draft.id, 'publish')).to_status, 'published');
  await assert.rejects(admin.transition(draft.id, 'publish'), e => e.code === 'invalid_transition');
  assert.deepEqual(server.audit.map(a => a.action),
    ['concept.submit', 'concept.reject', 'concept.submit', 'concept.approve', 'concept.publish']);
});

test('mock: completeness, reject note and non-staff', async () => {
  const server = Api.createMockServer();
  const editor = await mockAs('editor@example.test', server);
  const unlinked = (await editor.listAllConcepts()).find(c => c.code === 'syn-maths-unlinked');
  await assert.rejects(editor.transition(unlinked.id, 'submit'), e => e.code === 'completeness_failed' && e.details.length === 1);
  const publisher = await mockAs('publisher@example.test', server);
  const review = (await publisher.listAllConcepts()).find(c => c.status === 'in_review');
  await assert.rejects(publisher.transition(review.id, 'reject', 'no'), e => e.code === 'validation_error');
  const parent = await mockAs('parent@example.test', server);
  assert.equal(Api.cmsRoleFromMe(await parent.me()), null);
  await assert.rejects(parent.listAllConcepts(), e => e.status === 403);
});

test('mock: a mentor gets the Admin / mentor workspace but no CMS or people endpoints', async () => {
  const mentor = await mockAs('mentor@example.test', Api.createMockServer());
  const me = await mentor.me();
  assert.equal(Api.cmsRoleFromMe(me), 'mn');
  assert.equal(Api.canPublishFromMe(me), false);
  await assert.rejects(mentor.listAllConcepts(), e => e.status === 403);
  await assert.rejects(mentor.listStudents({}), e => e.status === 403);
});

test('mock: unknown accounts and short passwords cannot sign in', async () => {
  const client = Api.createClient({ config: { mode: 'mock' }, storage: memoryStorage() });
  await assert.rejects(client.signIn('someone@example.test', 'password-123'), e => e.code === 'invalid_credentials');
  await assert.rejects(client.signIn('editor@example.test', 'short'), e => e.code === 'invalid_credentials');
});

test('sign-out revokes the Supabase session and clears it even if revoke fails', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok-9', refresh_token: 'ref-9', expires_at: 9e15 }));
  const { client, calls } = liveClient(() => { throw new Error('offline'); }, { storage });
  await client.signOut();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example-ref.supabase.co/auth/v1/logout?scope=local');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok-9');
  assert.equal(calls[0].init.headers.apikey, 'public-anon-key');
  assert.equal(storage.getItem(Api.SESSION_KEY), null);
  await client.signOut(); // no session left: no second call
  assert.equal(calls.length, 1);
});

test('password reset: one request, same answer whether or not the account exists', async () => {
  const { client, calls } = liveClient(() => response(400, { msg: 'User not found' }));
  await client.requestPasswordReset('nobody@example.test', 'https://cms.example.test/auth.html');
  assert.equal(calls[0].url, 'https://example-ref.supabase.co/auth/v1/recover?redirect_to=' + encodeURIComponent('https://cms.example.test/auth.html'));
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'nobody@example.test' });
  assert.equal(calls[0].init.headers.Authorization, undefined);
});

test('password update uses the recovery token, then revokes it', async () => {
  const { client, calls } = liveClient(() => response(200, {}));
  await client.updatePassword('recovery-tok', 'new-password-1');
  assert.equal(calls[0].url, 'https://example-ref.supabase.co/auth/v1/user');
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer recovery-tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { password: 'new-password-1' });
  assert.equal(calls[1].url, 'https://example-ref.supabase.co/auth/v1/logout?scope=local');
  const expired = liveClient(() => response(401, {})).client;
  await assert.rejects(expired.updatePassword('old', 'new-password-1'), e => e.code === 'reset_link_expired');
  const weak = liveClient(() => response(422, {})).client;
  await assert.rejects(weak.updatePassword('t', 'new-password-1'), e => e.code === 'weak_password');
});

test('getConcept reads GET /cms/concepts/{id}', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok-1', expires_at: 9e15 }));
  const { client, calls } = liveClient(() => response(200, { id: 'a b' }), { storage });
  await client.getConcept('a b');
  assert.equal(calls[0].url, 'http://localhost:8000/api/v1/cms/concepts/a%20b');
  assert.equal(calls[0].init.method, 'GET');
});

test('mock: concept detail carries content for staff and 404s for unknown ids', async () => {
  const server = Api.createMockServer();
  const editor = await mockAs('editor@example.test', server);
  const all = await editor.listAllConcepts();
  const full = await editor.getConcept(all.find(c => c.code === 'syn-maths-rational-numbers').id);
  assert.equal(full.title_en, 'Rational numbers');
  assert.equal(full.questions.length, 5);
  assert.ok(full.questions.every(q => q.options.filter(o => o.is_correct).length === 1));
  const bare = await editor.getConcept(all.find(c => c.code === 'syn-maths-unlinked').id);
  assert.equal('title_en' in bare, false);
  assert.equal('_updated_by' in bare, false);
  await assert.rejects(editor.getConcept('00000000-0000-4000-a000-000000000099'), e => e.status === 404);
});

test('listStaff and listStudents call the super-admin endpoints', async () => {
  const storage = memoryStorage();
  storage.setItem(Api.SESSION_KEY, JSON.stringify({ access_token: 'tok-1', expires_at: 9e15 }));
  const { client, calls } = liveClient(() => response(200, { items: [], next_cursor: null }), { storage });
  await client.listStaff();
  await client.listStudents();
  await client.listStudents({ after: 'a b', limit: 500 });
  assert.deepEqual(calls.map(c => c.url), [
    'http://localhost:8000/api/v1/cms/staff',
    'http://localhost:8000/api/v1/cms/students?limit=50',
    'http://localhost:8000/api/v1/cms/students?limit=100&after=a%20b',
  ]);
  assert.ok(calls.every(c => c.init.method === 'GET'));
});

test('mock: staff and students are super-admin only, paged and audited', async () => {
  const server = Api.createMockServer();
  for (const who of ['editor@example.test', 'publisher@example.test', 'parent@example.test']) {
    const c = await mockAs(who, server);
    await assert.rejects(c.listStaff(), e => e.status === 403, who);
    await assert.rejects(c.listStudents(), e => e.status === 403, who);
  }
  const admin = await mockAs('admin@example.test', server);
  const staff = (await admin.listStaff()).items;
  assert.deepEqual(staff.map(s => s.roles[0]).sort(), ['content_editor', 'content_publisher', 'mentor', 'super_admin'], 'staff includes mentors, as GET /cms/staff does');
  assert.ok(staff.every(s => Object.keys(s).sort().join() === 'created_at,full_name,id,roles'));
  const first = await admin.listStudents({ limit: 5 });
  const second = await admin.listStudents({ limit: 5, after: first.next_cursor });
  const last = await admin.listStudents({ limit: 5, after: second.next_cursor });
  const all = [...first.items, ...second.items, ...last.items];
  assert.equal(all.length, 12);
  assert.equal(new Set(all.map(s => s.id)).size, 12);
  assert.equal(last.next_cursor, null);
  assert.ok(all.every(s => /^Demo Student \d\d$/.test(s.display_name)));
  assert.ok(all.every(s => Object.keys(s).sort().join() === 'board,created_at,display_name,grade,id,status'));
  assert.equal(server.audit.filter(a => a.action === 'students.list').length, 3);
});
