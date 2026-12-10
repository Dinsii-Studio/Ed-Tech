/* Dinsii Studio CMS — the only module that talks to the backend.
 *
 * Modes (window.DINSII_CONFIG.mode, see js/config.example.js):
 *   demo  The original prototype. No API calls; the UI uses its built-in sample data.
 *   mock  The real integration code path against an in-memory API that follows the
 *         FastAPI contract (docs/DINSII_API_CONTRACT.md in the backend). For local work
 *         and tests without a backend. Synthetic data only.
 *   live  FastAPI at apiBaseUrl, signed in with Supabase Auth (email + password).
 *
 * Rules:
 *   - Authorization is decided by the backend (roles from GET /me, RLS in PostgreSQL).
 *     Nothing here grants access; the UI only hides what the server would refuse.
 *   - The only key in the browser is the Supabase anon (publishable) key. Never put a
 *     service-role key, database URL or any other secret in the frontend.
 *   - The session lives in sessionStorage (cleared when the tab closes), never localStorage.
 *
 * Loads in the browser (window.DinsiiApi) and in Node (module.exports) for tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DinsiiApi = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SESSION_KEY = 'dinsii-cms-session';
  const API_PREFIX = '/api/v1';
  const REFRESH_MARGIN_MS = 60 * 1000;
  const TIMEOUT_MS = 15 * 1000;

  class ApiError extends Error {
    constructor(status, code, message, details, requestId) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.details = details || null;
      this.requestId = requestId || null;
    }
  }

  /* ---------- config safety ---------- */
  // js/config.js is served to every browser, so a secret placed there is already exposed.
  // Refuse to start (in any mode) rather than use it: Supabase secret keys (prefix built
  // below so the repository's secret scanner keeps matching only real keys) and legacy
  // service_role JWTs bypass RLS and must only ever live on a server.
  const SECRET_KEY_PREFIX = 'sb_' + 'secret_';
  function jwtRole(key) {
    const parts = String(key).split('.');
    if (parts.length !== 3) return null;
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8'));
      return payload && typeof payload.role === 'string' ? payload.role : null;
    } catch (_) {
      return null;
    }
  }

  function assertPublicKey(key) {
    if (key === undefined || key === null || key === '') return;
    const value = String(key).trim();
    if (value.toLowerCase().startsWith(SECRET_KEY_PREFIX) || jwtRole(value) === 'service_role') {
      throw new Error('js/config.js contains a secret (service-role) key. Remove it: only the publishable/anon key may be used in the browser.');
    }
  }

  function assertPublicUrl(name, value) {
    let url;
    try { url = new URL(value); } catch (_) { throw new Error('Live mode: ' + name + ' is not a valid URL.'); }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
      throw new Error('Live mode: ' + name + ' must use https (http is allowed only for localhost).');
    }
    if (url.username || url.password) {
      throw new Error('Live mode: ' + name + ' must not contain credentials.');
    }
  }

  function resolveMode(config) {
    const mode = config && config.mode;
    if (config) assertPublicKey(config.supabaseAnonKey);
    if (mode === 'live') {
      if (!config.apiBaseUrl || !config.supabaseUrl || !config.supabaseAnonKey) {
        throw new Error('Live mode needs apiBaseUrl, supabaseUrl and supabaseAnonKey in js/config.js.');
      }
      assertPublicUrl('apiBaseUrl', config.apiBaseUrl);
      assertPublicUrl('supabaseUrl', config.supabaseUrl);
      return 'live';
    }
    return mode === 'mock' ? 'mock' : 'demo';
  }

  /* ---------- session storage ---------- */
  function sessionStore(storage) {
    return {
      get() {
        try { const raw = storage && storage.getItem(SESSION_KEY); return raw ? JSON.parse(raw) : null; }
        catch (_) { return null; }
      },
      set(value) { try { storage && storage.setItem(SESSION_KEY, JSON.stringify(value)); } catch (_) {} },
      clear() { try { storage && storage.removeItem(SESSION_KEY); } catch (_) {} },
    };
  }

  /* ---------- CMS role from the verified /me response ---------- */
  // The CMS UI has three workspaces: sa (super admin), ce (content), mn (mentor).
  // Mentor / batch / attendance data is not in the backend yet: the mn workspace shows its
  // demo-mode views with the Demo data badge until a reviewed migration adds mentor reads.
  function cmsRoleFromMe(me) {
    const roles = new Set(((me && me.roles) || []).map(r => r.role));
    if (roles.has('super_admin')) return 'sa';
    // Admin / mentor workspace: existing database roles mentor and org_admin (no new role).
    // It wins over the content roles: an account with both opens the mentor workspace.
    if (roles.has('mentor') || roles.has('org_admin')) return 'mn';
    if (roles.has('content_publisher') || roles.has('content_editor')) return 'ce';
    return null;
  }
  function canPublishFromMe(me) {
    const roles = new Set(((me && me.roles) || []).map(r => r.role));
    return roles.has('super_admin') || roles.has('content_publisher');
  }

  /* ---------- error envelope ---------- */
  async function toApiError(response) {
    let body = null;
    try { body = await response.json(); } catch (_) {}
    const err = body && body.error;
    const requestId = response.headers && response.headers.get ? response.headers.get('x-request-id') : null;
    if (err && typeof err.code === 'string') {
      return new ApiError(response.status, err.code, err.message || 'Request failed.', err.details, requestId);
    }
    return new ApiError(response.status, 'http_' + response.status, 'The server returned an unexpected response.', null, requestId);
  }

  function newRequestId() {
    const c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && c.randomUUID) return c.randomUUID();
    return 'cms-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- client ---------- */
  function createClient(options) {
    const config = options.config || {};
    const mode = resolveMode(config);
    const fetchImpl = options.fetch || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
    const store = sessionStore(options.storage);
    const now = options.now || (() => Date.now());
    const onUnauthorized = options.onUnauthorized || (() => {});
    const mock = mode === 'mock' ? (options.mockServer || createMockServer()) : null;

    async function timedFetch(url, init) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
      try {
        return await fetchImpl(url, Object.assign({}, init, controller ? { signal: controller.signal } : {}));
      } catch (e) {
        throw new ApiError(0, 'network_error', 'Cannot reach the server. Check your connection and try again.');
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function supabaseToken(grant, body) {
      const response = await timedFetch(
        config.supabaseUrl.replace(/\/$/, '') + '/auth/v1/token?grant_type=' + grant,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey },
          body: JSON.stringify(body),
        }
      );
      if (!response.ok) {
        // Never echo Supabase's text: it can reveal whether an account exists.
        throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
      }
      const data = await response.json();
      if (!data || !data.access_token) throw new ApiError(502, 'bad_gateway', 'Sign-in returned no session.');
      const session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token || null,
        expires_at: now() + (Number(data.expires_in) || 3600) * 1000,
      };
      store.set(session);
      return session;
    }

    async function currentToken() {
      const session = store.get();
      if (!session || !session.access_token) return null;
      if (session.expires_at - now() > REFRESH_MARGIN_MS) return session.access_token;
      if (!session.refresh_token) return null;
      try { return (await supabaseToken('refresh_token', { refresh_token: session.refresh_token })).access_token; }
      catch (_) { store.clear(); return null; }
    }

    async function request(method, path, opts) {
      const body = opts && opts.body;
      if (mode === 'demo') throw new ApiError(0, 'demo_mode', 'The API is not used in demo mode.');
      if (mode === 'mock') {
        const session = store.get();
        const result = mock.handle(method, path, body, session && session.access_token);
        if (result.status === 401) { store.clear(); onUnauthorized(); }
        if (result.status >= 400) {
          const e = result.body.error;
          throw new ApiError(result.status, e.code, e.message, e.details, null);
        }
        return JSON.parse(JSON.stringify(result.body));
      }
      const token = await currentToken();
      if (!token) {
        store.clear(); onUnauthorized();
        throw new ApiError(401, 'authentication_required', 'Your session has ended. Please sign in again.');
      }
      const headers = { Authorization: 'Bearer ' + token, 'X-Request-ID': newRequestId() };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await timedFetch(config.apiBaseUrl.replace(/\/$/, '') + API_PREFIX + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
      });
      if (response.status === 401) {
        store.clear(); onUnauthorized();
        throw await toApiError(response);
      }
      if (!response.ok) throw await toApiError(response);
      if (response.status === 204) return null;
      return response.json();
    }

    async function signIn(email, password) {
      if (mode === 'demo') throw new ApiError(0, 'demo_mode', 'Sign-in is simulated in demo mode.');
      if (mode === 'mock') {
        const token = mock.signIn(email, password);
        if (!token) throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
        store.set({ access_token: token, refresh_token: null, expires_at: now() + 3600 * 1000 });
        return;
      }
      await supabaseToken('password', { email, password });
    }

    // Revokes this session's refresh token at Supabase (scope=local: other devices stay
    // signed in), then clears local state. Local state is cleared even if the call fails.
    async function signOut() {
      const session = store.get();
      store.clear();
      if (mode !== 'live' || !session || !session.access_token) return;
      try {
        await timedFetch(config.supabaseUrl.replace(/\/$/, '') + '/auth/v1/logout?scope=local', {
          method: 'POST',
          headers: { apikey: config.supabaseAnonKey, Authorization: 'Bearer ' + session.access_token },
          credentials: 'omit',
        });
      } catch (_) { /* best effort: the token still expires on its own */ }
    }

    // Sends a Supabase password-reset email. Always resolves the same way so the page
    // cannot reveal whether an account exists.
    async function requestPasswordReset(email, redirectTo) {
      if (mode !== 'live') throw new ApiError(0, 'not_live', 'Password reset is available only in live mode.');
      const url = config.supabaseUrl.replace(/\/$/, '') + '/auth/v1/recover' +
        (redirectTo ? '?redirect_to=' + encodeURIComponent(redirectTo) : '');
      try {
        await timedFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey },
          body: JSON.stringify({ email }),
          credentials: 'omit',
        });
      } catch (_) { /* same answer either way */ }
    }

    // Sets a new password with the short-lived recovery token from the reset link, then
    // revokes that recovery session so the user signs in again with the new password.
    async function updatePassword(recoveryToken, password) {
      if (mode !== 'live') throw new ApiError(0, 'not_live', 'Password reset is available only in live mode.');
      const base = config.supabaseUrl.replace(/\/$/, '') + '/auth/v1';
      const headers = { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: 'Bearer ' + recoveryToken };
      const response = await timedFetch(base + '/user', { method: 'PUT', headers, body: JSON.stringify({ password }), credentials: 'omit' });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new ApiError(401, 'reset_link_expired', 'This reset link is invalid or has expired. Request a new one.');
        }
        if (response.status === 422) {
          throw new ApiError(422, 'weak_password', 'Choose a different password: it must be at least 8 characters and not one you used before.');
        }
        throw new ApiError(response.status, 'reset_failed', 'Could not update the password. Try again.');
      }
      try { await timedFetch(base + '/logout?scope=local', { method: 'POST', headers, credentials: 'omit' }); } catch (_) {}
    }

    async function listAllConcepts() {
      const items = [];
      let after = null;
      for (let page = 0; page < 50; page++) {
        const query = '/cms/concepts?limit=100' + (after ? '&after=' + encodeURIComponent(after) : '');
        const result = await request('GET', query);
        items.push(...result.items);
        after = result.next_cursor;
        if (!after) break;
      }
      return items;
    }

    return {
      mode,
      request,
      signIn,
      signOut,
      hasSession: () => mode !== 'demo' && !!(store.get() || {}).access_token,
      me: () => request('GET', '/me'),
      listAllConcepts,
      getConcept: conceptId => request('GET', '/cms/concepts/' + encodeURIComponent(conceptId)),
      // Super admin only (403 for everyone else). Read only; no contact fields.
      listStaff: () => request('GET', '/cms/staff'),
      // One keyset page; pass the previous page's next_cursor as after. Audited server-side.
      listStudents: opts => {
        const o = opts || {};
        const query = ['limit=' + encodeURIComponent(Math.max(1, Math.min(100, Number(o.limit) || 50)))];
        if (o.after) query.push('after=' + encodeURIComponent(o.after));
        return request('GET', '/cms/students?' + query.join('&'));
      },
      requestPasswordReset,
      updatePassword,
      transition: (conceptId, action, note) =>
        request('POST', '/cms/content/concepts/' + encodeURIComponent(conceptId) + '/transitions',
          { body: note ? { action, note } : { action } }),
    };
  }

  /* ---------- in-memory mock of the FastAPI contract (synthetic data only) ---------- */
  // Mirrors app/domain/cms/service.py: same states, same roles, four-eyes, completeness,
  // same error codes. Keep the two in step when the contract changes.
  const MOCK_TRANSITIONS = {
    submit: { from: ['draft'], to: 'in_review', publisher: false, complete: true },
    approve: { from: ['in_review'], to: 'approved', publisher: true },
    reject: { from: ['in_review', 'approved'], to: 'draft', publisher: true },
    publish: { from: ['approved'], to: 'published', publisher: true, complete: true },
    archive: { from: ['published'], to: 'archived', publisher: true },
    restore: { from: ['archived'], to: 'draft', publisher: true },
  };

  function createMockServer() {
    const users = {
      'editor@example.test': { id: '00000000-0000-4000-8000-000000000001', name: 'Synthetic Editor', roles: ['content_editor'] },
      'publisher@example.test': { id: '00000000-0000-4000-8000-000000000002', name: 'Synthetic Publisher', roles: ['content_publisher'] },
      'admin@example.test': { id: '00000000-0000-4000-8000-000000000003', name: 'Synthetic Admin', roles: ['super_admin'] },
      'parent@example.test': { id: '00000000-0000-4000-8000-000000000004', name: 'Synthetic Parent', roles: ['parent'] },
      'mentor@example.test': { id: '00000000-0000-4000-8000-000000000005', name: 'Synthetic Mentor', roles: ['mentor'] },
    };
    // Same shape as GET /cms/students: minimal fields, synthetic names, oldest first.
    const students = Array.from({ length: 12 }, (_, k) => ({
      id: '00000000-0000-4000-d000-0000000000' + String(k + 10),
      display_name: 'Demo Student ' + String(k + 1).padStart(2, '0'),
      board: 'CBSE', grade: 8, status: 'pending_consent',
      created_at: '2026-12-01T09:' + String(k).padStart(2, '0') + ':00Z',
    }));
    const org = '00000000-0000-4000-8000-0000000000aa';
    const place = (chapter, order, position) => ({
      chapter_id: '00000000-0000-4000-9000-00000000000' + chapter, chapter_order: order, position,
      chapter_status: 'published', board: 'CBSE', grade: 8, subject_code: 'maths', subject_name: 'Mathematics',
    });
    const concepts = [
      ['10', 'syn-maths-rational-numbers', 2, 10, 'published', [place(1, 1, 1)], []],
      ['11', 'syn-maths-linear-equations', 3, 14, 'in_review', [place(1, 1, 2)], ['10']],
      ['12', 'syn-maths-squares', 2, 11, 'approved', [place(2, 2, 1)], ['10']],
      ['13', 'syn-maths-identities', 4, 15, 'draft', [place(2, 2, 2)], ['11']],
      ['14', 'syn-maths-unlinked', 1, 5, 'draft', [], []],
    ].map(([n, code, difficulty, est, status, placements, pre]) => ({
      id: '00000000-0000-4000-a000-0000000000' + n, code, difficulty, est_minutes: est, status,
      organization_id: null, updated_at: '2026-12-09T10:00:00Z', placements,
      prerequisite_ids: pre.map(p => '00000000-0000-4000-a000-0000000000' + p),
      _updated_by: null,
    }));
    // Tokens name the synthetic user, so a mock session survives the move from auth.html
    // to index.html. Mock data itself resets on each page load.
    const userFor = token => {
      const m = /^mock-user:(.+)$/.exec(token || '');
      return m ? users[m[1]] || null : null;
    };
    // Lesson content in the planned detail shape (FOUNDER_PLATFORM_EXECUTION_PLAN §10, C1).
    // Only two synthetic concepts carry it, so the preview's "not ready" path is exercised too.
    const mcq = (n, prompt, options, correct, explanation) => ({
      id: '00000000-0000-4000-b000-0000000000' + n, order_no: Number(n.slice(-1)) || 1, prompt, explanation,
      options: options.map((text, k) => ({ id: '00000000-0000-4000-c000-0000000' + n + '0' + k, order_no: k + 1, text, is_correct: k === correct })),
    });
    const content = {
      'syn-maths-rational-numbers': {
        title_en: 'Rational numbers', summary_en: 'Numbers that can be written as p/q, where q ≠ 0.',
        video: { provider: 'youtube', external_id: 'synthetic-v1', duration_s: 420 },
        key_points: ['A rational number is p/q with q ≠ 0.', 'Every integer is rational.', 'Rational numbers are closed under addition.'].map((text, k) => ({ order_no: k + 1, text })),
        questions: [1, 2, 3, 4, 5].map(k => mcq('1' + k, 'Synthetic question ' + k + ': is 3 < 7/2?', ['Yes', 'No'], 0, 'Because 7/2 = 3.5.')),
      },
      'syn-maths-linear-equations': {
        title_en: 'Linear equations in one variable', summary_en: 'Solving ax + b = c.',
        video: null,
        key_points: [{ order_no: 1, text: 'Do the same thing to both sides.' }],
        questions: [mcq('21', 'Solve x + 2 = 5.', ['2', '3', '7'], 1, 'Subtract 2 from both sides.')],
      },
    };
    const detail = c => Object.assign(pub(c), content[c.code] || {});
    const audit = [];
    const err = (status, code, message, details) => ({ status, body: { error: { code, message, details: details || null } } });
    const pub = c => { const { _updated_by, ...rest } = c; return rest; };

    return {
      audit,
      signIn(email, password) {
        const user = users[String(email || '').toLowerCase()];
        if (!user || !password || String(password).length < 8) return null;
        return 'mock-user:' + String(email).toLowerCase();
      },
      handle(method, rawPath, body, token) {
        const user = userFor(token);
        if (!user) return err(401, token ? 'invalid_token' : 'authentication_required', 'The access token is invalid or has expired.');
        const [path, query] = rawPath.split('?');
        const params = new URLSearchParams(query || '');
        const staff = user.roles.some(r => ['content_editor', 'content_publisher', 'super_admin'].includes(r));
        const publisher = user.roles.some(r => ['content_publisher', 'super_admin'].includes(r));
        if (method === 'GET' && path === '/me') {
          return { status: 200, body: { id: user.id, email: null, user_id: user.id, profile_exists: true, full_name: 'Synthetic user', roles: user.roles.map(role => ({ role, organization_id: org })), children: [] } };
        }
        if (path.startsWith('/cms/') && !staff) return err(403, 'forbidden', 'This account cannot use the CMS.');
        if (method === 'GET' && (path === '/cms/staff' || path === '/cms/students')) {
          if (!user.roles.includes('super_admin')) return err(403, 'forbidden', 'Only a super admin can view staff and students.');
          if (path === '/cms/staff') {
            const items = Object.values(users)
              .filter(u => u.roles.some(r => ['super_admin', 'org_admin', 'mentor', 'content_publisher', 'content_editor'].includes(r)))
              .map(u => ({ id: u.id, full_name: u.name, roles: u.roles.slice(), created_at: '2026-12-01T09:00:00Z' }));
            return { status: 200, body: { items } };
          }
          const after = params.get('after');
          const limit = Math.max(1, Math.min(100, Number(params.get('limit') || 50)));
          if (params.has('limit') && !/^\d+$/.test(params.get('limit'))) return err(422, 'validation_error', 'Request validation failed.');
          const start = after ? students.findIndex(s => s.id === after) + 1 : 0;
          if (after && start === 0) return { status: 200, body: { items: [], next_cursor: null } };
          const items = students.slice(start, start + limit);
          audit.push({ actor: user.id, action: 'students.list', count: items.length, after: after || null });
          return { status: 200, body: { items, next_cursor: start + limit < students.length ? items[items.length - 1].id : null } };
        }
        if (method === 'GET' && path === '/cms/concepts') {
          const status = params.get('status'), after = params.get('after');
          const limit = Math.max(1, Math.min(100, Number(params.get('limit') || 50)));
          const all = concepts.filter(c => (!status || c.status === status) && (!after || c.code > after)).sort((a, b) => a.code < b.code ? -1 : 1);
          const items = all.slice(0, limit);
          return { status: 200, body: { items: items.map(pub), next_cursor: all.length > limit ? items[items.length - 1].code : null } };
        }
        const d = /^\/cms\/concepts\/([^/]+)$/.exec(path);
        if (method === 'GET' && d) {
          const c = concepts.find(x => x.id === decodeURIComponent(d[1]));
          return c ? { status: 200, body: detail(c) } : err(404, 'not_found', 'Concept not found.');
        }
        const t = /^\/cms\/content\/concepts\/([^/]+)\/transitions$/.exec(path);
        if (method === 'POST' && t) {
          const rule = body && MOCK_TRANSITIONS[body.action];
          if (!rule) return err(422, 'validation_error', 'Request validation failed.');
          const note = body.note ? String(body.note).trim() : '';
          if (body.action === 'reject' && note.length < 5) return err(422, 'validation_error', 'Request validation failed.');
          if (rule.publisher && !publisher) return err(403, 'forbidden', 'Only a content publisher can ' + body.action + ' content.');
          const c = concepts.find(x => x.id === decodeURIComponent(t[1]));
          if (!c) return err(404, 'not_found', 'Concept not found.');
          if (!rule.from.includes(c.status)) return err(409, 'invalid_transition', 'Cannot ' + body.action + ' a concept that is ' + c.status.replace('_', ' ') + '.');
          if (body.action === 'approve' && c._updated_by === user.id) return err(403, 'approver_is_author', 'A concept must be approved by someone other than its submitter.');
          if (rule.complete && !c.placements.length) return err(422, 'completeness_failed', 'The concept is not ready.', [{ check: 'linked_to_chapter', message: 'Link the concept to at least one chapter.' }]);
          const from = c.status;
          c.status = rule.to; c._updated_by = user.id; c.updated_at = new Date().toISOString();
          audit.push({ actor: user.id, action: 'concept.' + body.action, from, to: rule.to, reason: note || null });
          return { status: 200, body: { concept_id: c.id, action: body.action, from_status: from, to_status: rule.to, updated_at: c.updated_at } };
        }
        return err(404, 'not_found', 'The requested resource was not found.');
      },
    };
  }

  return { ApiError, createClient, createMockServer, cmsRoleFromMe, canPublishFromMe, resolveMode, SESSION_KEY };
});
