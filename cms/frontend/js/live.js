/* Connects the existing CMS views to the FastAPI backend in mock and live modes.
 *
 * In demo mode this file does nothing and the prototype behaves exactly as before.
 * Otherwise it:
 *   1. checks the session and reads roles from GET /me (the server decides the role);
 *   2. loads concepts from GET /cms/concepts and maps them into the CMS's concept list;
 *   3. sends review actions to POST /cms/content/concepts/{id}/transitions;
 *   4. refuses actions that have no backend endpoint yet, instead of faking them.
 *
 * Map (API -> CMS concept object, see index.html `C`):
 *   code -> id and n (titles need concept_translations, not migrated yet)
 *   difficulty -> d, est_minutes -> m, status -> st (draft: dr; in_review/approved: rev;
 *   published: pub; archived: hidden), placements -> ch and s, prerequisite_ids -> pre.
 */
(function (root, factory) {
  const live = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = live;
  else root.DinsiiLive = live;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const STATUS = { draft: 'dr', in_review: 'rev', approved: 'rev', published: 'pub' };
  const COLUMNS = [100, 310, 520, 730];
  const UNSUPPORTED =
    '[data-new],[data-edit],[data-fs],[data-del],[data-add],[data-ap],[data-save],[data-up]';

  // Server text goes into innerHTML in a few legacy templates without esc(); keep it inert.
  const plain = v => String(v == null ? '' : v).replace(/[<>&"'`]/g, '');

  function relative(iso, nowMs) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    const m = Math.max(0, Math.round((nowMs - t) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.round(h / 24);
    return d === 1 ? 'Yesterday' : d + ' days ago';
  }

  /* Pure: API items -> CMS concept objects. Exported for tests. */
  function mapConcepts(items, nowMs) {
    const visible = items.filter(item => STATUS[item.status]);
    const index = new Map(visible.map((item, i) => [item.id, i]));
    return visible.map((item, i) => {
      const placements = item.placements || [];
      const first = placements[0];
      return {
        i,
        id: plain(item.code),
        n: plain(item.code),
        d: item.difficulty,
        m: item.est_minutes,
        st: STATUS[item.status],
        u: (item.status === 'approved' ? 'Approved · ' : '') + relative(item.updated_at, nowMs),
        ch: placements.map(p =>
          plain(p.board + ' · Class ' + p.grade + ' · ' + p.subject_name + ' · Ch ' + p.chapter_order)),
        ds: '',
        kp: [],
        tr: [0, 0, 0, 0],
        s: plain(first ? first.subject_name : 'Unlinked'),
        pre: (item.prerequisite_ids || []).filter(id => index.has(id)).map(id => index.get(id)),
        x: COLUMNS[i % COLUMNS.length],
        y: 90 + 120 * Math.floor(i / COLUMNS.length),
        apiId: item.id,
        apiStatus: item.status,
      };
    });
  }

  /* Pure: the review queue (in_review and approved concepts). */
  function reviewQueue(concepts) {
    return concepts
      .filter(c => c.apiStatus === 'in_review' || c.apiStatus === 'approved')
      .map((c, k) => ({ id: k + 1, t: c.n, ty: 'Concept', by: c.apiStatus === 'approved' ? 'Approved' : 'Submitted', w: c.u, apiId: c.apiId, apiStatus: c.apiStatus }));
  }

  /* The publish button in the queue: approve first when still in review. */
  function publishPlan(apiStatus) {
    if (apiStatus === 'in_review') return ['approve', 'publish'];
    if (apiStatus === 'approved') return ['publish'];
    return [];
  }

  let client = null, canPublish = false, busy = false;
  const config = () => root.DINSII_CONFIG || { mode: 'demo' };

  function getClient() {
    if (!client) {
      client = root.DinsiiApi.createClient({
        config: config(),
        storage: root.sessionStorage,
        onUnauthorized: () => root.location.replace('auth.html?expired=1'),
      });
    }
    return client;
  }

  function isLive() {
    try { return getClient().mode !== 'demo'; } catch (_) { return false; }
  }

  function message(html) {
    const m = root.document.querySelector('#m');
    if (m) m.innerHTML = '<div class="v"><div class="cd emp">' + html + '</div></div>';
  }

  function showError(e, retry) {
    const ref = e && e.requestId ? '<p class="note">Reference: ' + plain(e.requestId) + '</p>' : '';
    message('<h2>Could not load the CMS</h2><p class="lead">' + plain(e && e.message || 'Unexpected error.') +
      '</p>' + ref + '<button class="bt" id="live-retry">Try again</button>');
    const b = root.document.querySelector('#live-retry');
    if (b) b.onclick = retry;
  }

  async function reload() {
    const items = await getClient().listAllConcepts();
    const mapped = mapConcepts(items, Date.now());
    /* global C, Q, REC, LIVE, SL */
    C.splice(0, C.length, ...mapped);
    Q.splice(0, Q.length, ...reviewQueue(mapped));
    REC.splice(0, REC.length, ...[...items]
      .filter(i => STATUS[i.status])
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      .slice(0, 5)
      .map(i => [plain(i.code), 'Status: ' + i.status.replace('_', ' '), STATUS[i.status], relative(i.updated_at, Date.now())]));
    LIVE.pub = 0;
    return mapped.length;
  }

  function note(text) {
    /* global ACT */
    ACT.unshift(['You', text, 'just now']);
    ACT.length = Math.min(ACT.length, 12);
  }

  async function run(actions, concept, reason) {
    if (busy) return;
    busy = true;
    try {
      for (const action of actions) {
        await getClient().transition(concept.apiId, action, action === 'reject' ? reason : undefined);
        note(action + ' ' + concept.n);
      }
      await reload();
      root.toast(actions[actions.length - 1] === 'publish' ? 'Published · ' + concept.n : 'Saved · ' + concept.n);
    } catch (e) {
      const extra = e.details && e.details.length ? ' ' + e.details.map(d => d.message).join(' ') : '';
      root.toast((e.message || 'Request failed.') + extra);
      try { await reload(); } catch (_) {}
    } finally {
      busy = false;
      root.document.querySelector('#ov').innerHTML = '';
      root.render();
    }
  }

  function installHandlers() {
    const doc = root.document;
    doc.addEventListener('click', e => {
      const t = e.target, g = s => t.closest && t.closest(s);
      let a;
      if (g(UNSUPPORTED)) {
        e.stopImmediatePropagation(); e.preventDefault();
        return root.toast('Not available yet: the backend has no endpoint for this action.');
      }
      if ((a = g('[data-pq]'))) {
        e.stopImmediatePropagation();
        const item = Q.find(x => x.id === +a.dataset.pq);
        const concept = item && C.find(c => c.apiId === item.apiId);
        if (!concept) return;
        if (!canPublish) return root.toast('Only a content publisher can publish.');
        return run(publishPlan(concept.apiStatus), concept);
      }
      if ((a = g('[data-rj]'))) {
        e.stopImmediatePropagation();
        const text = (doc.querySelector('#rf') || {}).value || '';
        if (text.trim().length < 5) {
          doc.querySelector('#re').textContent = 'Please write at least 5 characters of feedback';
          return;
        }
        const item = Q.find(x => x.id === +a.dataset.rj);
        const concept = item && C.find(c => c.apiId === item.apiId);
        if (concept) return run(['reject'], concept, text.trim());
        return;
      }
      if ((a = g('[data-set]'))) {
        e.stopImmediatePropagation();
        const [i, target] = a.dataset.set.split(':');
        const concept = C[+i];
        if (!concept) return;
        if (target === 'rev' && concept.apiStatus === 'draft') return run(['submit'], concept);
        if (target === 'pub' && publishPlan(concept.apiStatus).length) {
          if (!canPublish) return root.toast('Only a content publisher can publish.');
          return run(publishPlan(concept.apiStatus), concept);
        }
        if (target === 'dr' && (concept.apiStatus === 'in_review' || concept.apiStatus === 'approved')) {
          const item = Q.find(x => x.apiId === concept.apiId);
          if (item) return root.rej(item.id);
        }
        return root.toast('That change is not a step in the review workflow.');
      }
    }, true);
  }

  async function boot() {
    let c;
    try { c = getClient(); } catch (e) { showError(e, () => root.location.reload()); return false; }
    if (c.mode === 'demo') return true;
    if (!c.hasSession()) { root.location.replace('auth.html'); return false; }
    message('<h2>Loading…</h2><p class="lead">Fetching your workspace from the server.</p>');
    try {
      const me = await c.me();
      const role = root.DinsiiApi.cmsRoleFromMe(me);
      if (!role) {
        c.signOut();
        root.location.replace('auth.html?denied=1');
        return false;
      }
      canPublish = root.DinsiiApi.canPublishFromMe(me);
      try { root.sessionStorage.setItem('dinsii-role', role); } catch (_) {}
      /* global can, ACT */
      can.pub = () => canPublish;
      can.edit = () => true;
      ACT.length = 0;
      const count = await reload();
      installHandlers();
      if (!count) setTimeout(() => root.toast('No concepts yet. Content enters through the import script.'), 400);
      return true;
    } catch (e) {
      if (e && e.status === 401) return false;
      showError(e, () => root.location.reload());
      return false;
    }
  }

  return {
    boot,
    isLive,
    signOut: () => { try { getClient().signOut(); } catch (_) {} },
    mapConcepts,
    reviewQueue,
    publishPlan,
  };
});
