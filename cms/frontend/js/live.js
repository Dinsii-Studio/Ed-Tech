/* Connects the existing CMS views to the FastAPI backend in mock and live modes.
 *
 * In demo mode this file does nothing and the prototype behaves exactly as before.
 * Otherwise it:
 *   1. checks the session and reads roles from GET /me (the server decides the role);
 *   2. loads concepts from GET /cms/concepts and maps them into the CMS's concept list;
 *   3. sends review actions to POST /cms/content/concepts/{id}/transitions;
 *   4. refuses actions that have no backend endpoint yet, instead of faking them;
 *   5. shows a read-only lesson preview from GET /cms/concepts/{id} in the concept sheet,
 *      so a publisher reads the content (title, video, key points, questions with the
 *      correct option) before publishing. Fields the server does not send yet are shown
 *      as missing, never invented. A REPLACE_ME video id counts as no video.
 *   6. for a super admin, fills the read-only Staff and All Students views from
 *      GET /cms/staff and GET /cms/students (see peopleView), and the Students, Admins /
 *      mentors and Content managers cards of the Platform Overview with live counts;
 *   7. keeps every demo-mode view and dock icon for each role (decorate): views the API
 *      does not back yet keep their demo content and carry the "Demo data" badge, so a
 *      sample figure is never read as a measured one. "Recent content activity" is built
 *      from the live concept list (status and time of each concept's last change).
 *
 * Map (API -> CMS concept object, see index.html `C`):
 *   code -> id; title_en (when the server sends it) or code -> n; summary_en -> ds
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
  // Lesson text can contain maths such as "3 < 7/2": escape it rather than strip it.
  const escHtml = v => String(v == null ? '' : v).replace(/[&<>"'`]/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[ch]);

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
        n: plain(item.title_en || item.code),
        d: item.difficulty,
        m: item.est_minutes,
        st: STATUS[item.status],
        u: (item.status === 'approved' ? 'Approved · ' : '') + relative(item.updated_at, nowMs),
        ch: placements.map(p =>
          plain(p.board + ' · Class ' + p.grade + ' · ' + p.subject_name + ' · Ch ' + p.chapter_order)),
        ds: plain(item.summary_en || ''),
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

  /* Pure: what the publish check will require, from a concept detail response.
     Rules from FOUNDER_PLATFORM_EXECUTION_PLAN §9: title, one video, 3–8 key points,
     at least 5 questions each with exactly one correct option. The server enforces them;
     this only tells the reviewer what is missing. */
  // The import files use this id until a real video exists; the backend's publish check
  // refuses it (PLACEHOLDER_VIDEO_ID in app/domain/cms/service.py), so the preview must too.
  const PLACEHOLDER_VIDEO_ID = 'replace_me';
  const isPlaceholderVideo = v =>
    !!(v && v.external_id) && String(v.external_id).trim().toLowerCase() === PLACEHOLDER_VIDEO_ID;
  const hasRealVideo = v => !!(v && v.external_id) && !isPlaceholderVideo(v);

  function readiness(detail) {
    const d = detail || {};
    const kp = Array.isArray(d.key_points) ? d.key_points : null;
    const qs = Array.isArray(d.questions) ? d.questions : null;
    const oneCorrect = q => Array.isArray(q.options) && q.options.filter(o => o.is_correct === true).length === 1;
    return [
      { label: 'Title', ok: !!(d.title_en && String(d.title_en).trim()) },
      { label: 'Video', ok: hasRealVideo(d.video) },
      { label: '3–8 key points', ok: !!kp && kp.length >= 3 && kp.length <= 8 },
      { label: '5+ questions', ok: !!qs && qs.length >= 5 },
      { label: 'One correct option each', ok: !!qs && qs.length > 0 && qs.every(oneCorrect) },
    ];
  }

  /* Pure: true when the server sent any lesson content fields at all. */
  function hasContentFields(detail) {
    return !!detail && ['title_en', 'summary_en', 'video', 'key_points', 'questions'].some(k => k in detail);
  }

  function videoLink(video) {
    if (!hasRealVideo(video)) return '';
    const id = encodeURIComponent(String(video.external_id));
    if (video.provider === 'youtube') return 'https://www.youtube.com/watch?v=' + id;
    if (video.provider === 'vimeo') return 'https://vimeo.com/' + id;
    return '';
  }

  /* Pure: preview HTML for one concept detail. Every server value is escaped. */
  function previewHtml(detail) {
    const tags = readiness(detail).map(r =>
      '<span class="tg" style="' + (r.ok ? 'color:var(--ok);border-color:var(--ok)' : '') + '">' + (r.ok ? '✓' : '○') + ' ' + r.label + '</span>').join('');
    let html = '<div class="eb">Lesson preview · read only</div>';
    if (!hasContentFields(detail)) {
      return html + '<p class="note">The server does not send lesson content for this concept yet. Title, video, key points and questions appear here once the backend returns them from GET /cms/concepts/{id}. Check the import file before publishing.</p>' +
        '<div class="eb">Publish check</div><div class="tn">' + tags + '</div>';
    }
    const d = detail;
    html += '<h3 style="font:400 28px \'Instrument Serif\';margin:4px 0">' + escHtml(d.title_en || 'Untitled') + '</h3>';
    html += '<p class="lead" style="font-size:14px;margin:4px 0 10px">' + (d.summary_en ? escHtml(d.summary_en) : 'No summary.') + '</p>';
    html += '<div class="eb">Publish check</div><div class="tn">' + tags + '</div>';
    const v = d.video, link = videoLink(v);
    html += '<div class="eb">Video</div>' + (isPlaceholderVideo(v)
      ? '<p class="note">Placeholder video id (' + escHtml(v.external_id) + '). Replace it with the real video id before publishing.</p>'
      : v && v.external_id
      ? '<p class="note">' + escHtml(v.provider || 'video') + ' · ' + escHtml(v.external_id) +
        (v.duration_s ? ' · ' + Math.round(Number(v.duration_s) / 60) + ' min' : '') +
        (link ? ' · <a href="' + escHtml(link) + '" target="_blank" rel="noopener noreferrer">Open video</a>' : '') + '</p>'
      : '<p class="note">No video yet.</p>');
    const kp = Array.isArray(d.key_points) ? d.key_points : [];
    html += '<div class="eb">Key points · ' + kp.length + '</div>' + (kp.length
      ? '<ol style="margin:0 0 8px 18px;padding:0">' + kp.map(k => '<li style="margin:4px 0">' + escHtml(k && k.text) + '</li>').join('') + '</ol>'
      : '<p class="note">No key points yet.</p>');
    const qs = Array.isArray(d.questions) ? d.questions : [];
    html += '<div class="eb">Questions · ' + qs.length + ' · correct option shown to staff only</div>' + (qs.length
      ? qs.map((q, n) => '<div class="cd" style="padding:12px 16px;margin:8px 0"><b>' + (n + 1) + '. ' + escHtml(q.prompt) + '</b>' +
          '<ul style="list-style:none;margin:8px 0 0;padding:0">' + (q.options || []).map(o =>
            '<li style="margin:3px 0;' + (o.is_correct ? 'color:var(--ok);font-weight:500' : '') + '">' + (o.is_correct ? '✓ ' : '○ ') + escHtml(o.text) + (o.is_correct ? ' <small>(correct)</small>' : '') + '</li>').join('') + '</ul>' +
          (q.explanation ? '<p class="note" style="margin:6px 0 0">Why: ' + escHtml(q.explanation) + '</p>' : '') + '</div>').join('')
      : '<p class="note">No questions yet.</p>');
    return html;
  }

  /* ---------- read-only people lists (super admin, live and mock modes) ----------
     GET /cms/staff and GET /cms/students. Minimal fields only: the server sends no email,
     phone, birth date or guardian data, and these views ask for none. Every value from the
     server is escaped. Each student page the server returns is recorded in its audit log. */
  const ROLE_LABEL = {
    super_admin: 'Super admin', content_publisher: 'Content publisher', content_editor: 'Content editor',
    org_admin: 'Organization admin', mentor: 'Mentor',
  };
  const STUDENT_STATUS = { pending_consent: 'Pending consent', active: 'Active', suspended: 'Suspended', deleted: 'Deleted' };
  const day = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ''; };
  const table = (head, rows) => '<div class="cd tw"><table class="tb"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';

  /* Pure: staff table HTML from GET /cms/staff items. */
  function staffTableHtml(items) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return '<p class="note">No staff accounts yet. Staff are added with scripts/provision_staff.py.</p>';
    return '<p class="note" style="margin:0 0 10px">' + list.length + ' staff · read only</p>' +
      table(['Name', 'Roles', 'Added'], list.map(m => [
        '<b>' + escHtml(m.full_name) + '</b>',
        (Array.isArray(m.roles) ? m.roles : []).map(r => '<span class="tg">' + escHtml(ROLE_LABEL[r] || r) + '</span>').join(' '),
        escHtml(day(m.created_at)),
      ]));
  }

  /* Pure: student table HTML from GET /cms/students items (one or more pages). */
  function studentsTableHtml(items, hasMore) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return '<p class="note">No students yet.</p>';
    return '<p class="note" style="margin:0 0 10px">' + list.length + (hasMore ? '+' : '') + ' students · read only · each page you open is recorded in the audit log</p>' +
      table(['Student', 'Board', 'Class', 'Status', 'Added'], list.map(s => [
        '<b>' + escHtml(s.display_name) + '</b>',
        escHtml(s.board || '—'),
        s.grade == null ? '—' : escHtml(s.grade),
        escHtml(STUDENT_STATUS[s.status] || s.status),
        escHtml(day(s.created_at)),
      ])) +
      (hasMore ? '<button class="bt o" data-live-more style="margin-top:12px">Load more</button>' : '');
  }

  let peopleSeq = 0, studentsState = { items: [], cursor: null };

  async function fillPeople(kind, seq, append) {
    const box = root.document ? root.document.querySelector('#live-people') : null;
    const stale = () => seq !== peopleSeq || !box || !box.isConnected;
    if (!box) return;
    try {
      if (kind === 'staff') {
        const result = await getClient().listStaff();
        if (!stale()) box.innerHTML = staffTableHtml(result.items);
        return;
      }
      const page = await getClient().listStudents({ after: append ? studentsState.cursor : null, limit: 50 });
      if (stale()) return;
      studentsState = { items: (append ? studentsState.items : []).concat(page.items || []), cursor: page.next_cursor || null };
      box.innerHTML = studentsTableHtml(studentsState.items, !!studentsState.cursor);
    } catch (e) {
      if (stale()) return;
      box.innerHTML = '<p class="note">Could not load the list: ' + escHtml(e && e.message || 'request failed') + '</p>';
    }
  }

  /* The body of the Staff / All Students view. render() is synchronous, so the list is
     fetched right after the placeholder is in the page. */
  function peopleView(kind) {
    const seq = ++peopleSeq;
    if (kind !== 'staff') studentsState = { items: [], cursor: null };
    setTimeout(() => fillPeople(kind, seq, false), 0);
    return '<div id="live-people" data-kind="' + (kind === 'staff' ? 'staff' : 'students') + '"><p class="note">Loading from the server…</p></div>';
  }

  /* Pure: "Recent content activity" rows [title, what happened, when], newest first, from
     GET /cms/concepts items. Content staff cannot read the audit log (super admin only), so
     the feed shows each concept's current status and the time of its last change. */
  const ACTIVITY = { draft: 'saved as a draft', in_review: 'submitted for review', approved: 'approved', published: 'published' };
  function activityFeed(items, nowMs, n) {
    const rows = (Array.isArray(items) ? items : [])
      .filter(i => ACTIVITY[i.status] && Number.isFinite(Date.parse(i.updated_at)))
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      .slice(0, n || 12)
      .map(i => [plain(i.title_en || i.code), ACTIVITY[i.status], relative(i.updated_at, nowMs)]);
    return rows.length ? rows : [['No content activity yet', 'New content enters through the import script.', '']];
  }

  /* Pure: Platform Overview counts from GET /cms/staff items and the student total. */
  function peopleCounts(staff, students) {
    const list = Array.isArray(staff) ? staff : [];
    const has = (m, roles) => (Array.isArray(m.roles) ? m.roles : []).some(r => roles.includes(r));
    return {
      students,
      mentors: list.filter(m => has(m, ['mentor', 'org_admin'])).length,
      content: list.filter(m => has(m, ['content_editor', 'content_publisher'])).length,
    };
  }

  const reEsc = t => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  /* Pure: replace the value (and optionally the subtitle) of one dashboard card, matched by
     its label. sub receives the current subtitle HTML. */
  function setKpi(html, label, value, sub) {
    const re = new RegExp('(<div class="eb">' + reEsc(label) + '</div><b>)[^<]*(</b><small>)([\\s\\S]*?)(</small>)');
    return html.replace(re, (m, a, b, old, c) => {
      const keep = m.slice(a.length, m.length - b.length - old.length - c.length);
      return a + (value == null ? keep : value) + b + (sub ? sub(old) : old) + c;
    });
  }

  /* Pure: the demo Platform Overview with live people counts. counts: object (loaded),
     null (still loading) or false (failed). Cards with no backend yet get the Demo data badge. */
  function liveSaDash(html, counts, badge, name) {
    const v = k => counts ? String(counts[k]) : counts === null ? '…' : '—';
    const live = () => counts === false ? 'could not load' : 'live';
    let out = html.replace(', Raihan.', name ? ', ' + plain(name) + '.' : '.');
    out = setKpi(out, 'Students', v('students'), () => live() + ' · all students');
    out = setKpi(out, 'Admins / mentors', v('mentors'), () => live() + ' · from Staff');
    out = setKpi(out, 'Content managers', v('content'), () => live() + ' · from Staff');
    for (const label of ['Active batches', 'Present today', 'Absent today', 'Attendance', 'Learning progress']) {
      out = setKpi(out, label, null, old => (old ? old + ' ' : '') + badge);
    }
    return out;
  }

  /* Pure: adds the Demo data badge to a view that has no backend yet (once, after the
     view's description), unless the view already carries it. */
  function markDemo(html, badge) {
    if (typeof html !== 'string' || html.indexOf('Demo data') !== -1) return html;
    const i = html.indexOf('<p class="lead"');
    if (i < 0) return badge + html;
    const j = html.indexOf('</p>', i);
    return html.slice(0, j) + ' ' + badge + html.slice(j);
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

  let client = null, canPublish = false, busy = false, previewSeq = 0, displayName = '', cmsRole = null, counts = null;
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
    /* global ACT */
    ACT.splice(0, ACT.length, ...activityFeed(items, Date.now(), 12));
    LIVE.pub = 0;
    return mapped.length;
  }

  /* Super admin: live counts for the Platform Overview. Reads GET /cms/staff and pages of
     GET /cms/students (each page is recorded in the server's audit log, as for the list). */
  async function loadCounts() {
    const staff = (await getClient().listStaff()).items || [];
    let total = 0, after = null;
    for (let page = 0; page < 100; page++) {
      const result = await getClient().listStudents({ after, limit: 100 });
      total += (result.items || []).length;
      after = result.next_cursor || null;
      if (!after) break;
    }
    return peopleCounts(staff, total);
  }

  async function run(actions, concept, reason) {
    if (busy) return;
    busy = true;
    try {
      for (const action of actions) {
        await getClient().transition(concept.apiId, action, action === 'reject' ? reason : undefined);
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

  /* Wraps the CMS's sheet(i) so live mode shows the server's lesson content read-only. */
  function installPreview() {
    const original = root.sheet;
    if (typeof original !== 'function') return;
    root.sheet = function (i) {
      original(i);
      const concept = C[i];
      const box = root.document.querySelector('#ov .sh');
      if (!concept || !box) return;
      // Editing has no backend endpoint yet: make the demo editing controls inert.
      box.querySelectorAll('[contenteditable]').forEach(el => el.setAttribute('contenteditable', 'false'));
      box.querySelectorAll('[data-add],[data-edit],[data-del]').forEach(el => { el.hidden = true; });
      // The demo's completeness, language and key-point blocks have no server data behind
      // them; the preview below replaces them.
      box.querySelectorAll('.eb').forEach(eb => {
        if (!/^(Lesson completeness|Languages|Key points)/.test(eb.textContent)) return;
        let next = eb.nextElementSibling;
        while (next && (next.classList.contains('tn') || next.classList.contains('kp'))) {
          const gone = next; next = next.nextElementSibling; gone.remove();
          if (gone.classList.contains('tn')) break;
        }
        eb.remove();
      });
      const slot = root.document.createElement('div');
      slot.id = 'live-preview';
      slot.style.marginTop = '18px';
      slot.innerHTML = '<div class="eb">Lesson preview</div><p class="note">Loading from the server…</p>';
      box.appendChild(slot);
      const seq = ++previewSeq;
      getClient().getConcept(concept.apiId).then(detail => {
        if (seq !== previewSeq || !slot.isConnected) return;
        slot.innerHTML = previewHtml(detail);
      }).catch(e => {
        if (seq !== previewSeq || !slot.isConnected) return;
        slot.innerHTML = '<div class="eb">Lesson preview</div><p class="note">Could not load the preview: ' + escHtml(e && e.message || 'request failed') + '</p>';
      });
    };
  }

  function installHandlers() {
    const doc = root.document;
    doc.addEventListener('click', e => {
      const t = e.target, g = s => t.closest && t.closest(s);
      let a;
      if (g('[data-live-more]')) {
        e.stopImmediatePropagation(); e.preventDefault();
        const button = g('[data-live-more]');
        button.disabled = true; button.textContent = 'Loading…';
        return fillPeople('students', peopleSeq, true);
      }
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
      cmsRole = role;
      canPublish = root.DinsiiApi.canPublishFromMe(me);
      displayName = plain(me && me.full_name || '').split(' ')[0] || '';
      try { root.sessionStorage.setItem('dinsii-role', role); } catch (_) {}
      /* global can */
      can.pub = () => canPublish;
      can.edit = () => role !== 'mn';
      installHandlers();
      // Admin / mentor: the CMS concept endpoints are for content staff only, and mentor
      // data has no backend yet, so the mentor workspace keeps its demo data (badged).
      if (role === 'mn') return true;
      const count = await reload();
      installPreview();
      if (role === 'sa') {
        loadCounts().then(c => { counts = c; }, () => { counts = false; })
          .then(() => { /* global view */ if (view === 'dashboard') root.render(); });
      }
      if (!count) setTimeout(() => root.toast('No concepts yet. Content enters through the import script.'), 400);
      return true;
    } catch (e) {
      if (e && e.status === 401) return false;
      showError(e, () => root.location.reload());
      return false;
    }
  }

  /* Called by WS.install() in mock/live mode, after the role's views and dock are set up.
     ws: { V, V2, role, demo } from workspaces.js. Every demo-mode view stays; only the parts
     the API backs are replaced, and the rest get the Demo data badge. */
  function decorate(ws) {
    const { V, V2, role, demo } = ws;
    const liveViews = role === 'mn' ? [] : ['dashboard', 'curriculum', 'reviews'].concat(role === 'sa' ? ['staff', 'allstu'] : []);
    if (role === 'sa') {
      const base = V2.saDash;
      V2.saDash = () => liveSaDash(base(), counts, demo, displayName);
    }
    if (role !== 'mn') {
      const baseCm = V2.cmDash, baseCur = V.curriculum;
      V2.cmDash = () => baseCm().replace(', Ananya.', displayName ? ', ' + displayName + '.' : '.')
        .replace('awaiting a super admin', 'awaiting a publisher');
      V.curriculum = () => baseCur().replace('Click a concept to open it · sample data', 'Click a concept to open it · live data')
        .replace('>Browse by board</h3>', '>Browse by board ' + demo + '</h3>');
    }
    if (role === 'sa') {
      // Same header as before, body from the server. Keeps the "Back to dashboard" button
      // that workspaces.js adds when the view is opened from a dashboard card.
      const back = f => { const m = /^<button class="bt o" data-v="dashboard"[^>]*>[^<]*<\/button>/.exec(f()); return m ? m[0] : ''; };
      const baseStaff = V.staff, baseStu = V.allstu;
      /* global ph */
      V.staff = () => back(baseStaff) + ph('People', 'Staff', 'Staff accounts and their roles · live data from the server, read only.', 'profiles · user_roles') + peopleView('staff');
      V.allstu = () => back(baseStu) + ph('Management', 'All Students', 'Every student, minimal fields · live data from the server, read only.', 'students') + peopleView('students');
    }
    Object.keys(V).forEach(k => {
      if (liveViews.includes(k) || typeof V[k] !== 'function') return;
      const f = V[k];
      V[k] = (...args) => markDemo(f(...args), demo);
    });
  }

  return {
    boot,
    decorate,
    activityFeed,
    peopleCounts,
    setKpi,
    liveSaDash,
    markDemo,
    isLive,
    signOut: async () => { try { await getClient().signOut(); } catch (_) {} },
    displayName: () => displayName,
    mapConcepts,
    readiness,
    isPlaceholderVideo,
    hasContentFields,
    previewHtml,
    staffTableHtml,
    studentsTableHtml,
    peopleView,
    reviewQueue,
    publishPlan,
  };
});
