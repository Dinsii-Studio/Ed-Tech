/**
 * #/student/learn/english: mounts the English page and owns its lifecycle.
 *
 * Data: mock mode only. The page gets the real english-reads.js client with
 * the in-memory fixture transport (english-fixtures.js). In any other API mode
 * no client is created and a "not connected" notice is shown instead, because
 * live learner reads need real authentication, which does not exist yet.
 *
 * Lifecycle (the router has no exit hook, so the host listens itself):
 * - Route exit: the router re-renders on every hashchange, so the first
 *   hashchange after mounting always replaces this page. It calls destroy().
 *   A listener added while the router handles the hashchange that created the
 *   page is not run for that same event (DOM dispatch rules).
 * - Leaving the document (logout link, reload, closing the tab): pagehide
 *   calls destroy(). If the browser later restores the page from its
 *   back/forward cache, the page reloads so the route guard runs again.
 * - Account switch: when the tab becomes visible or focused again, or another
 *   same-tab document changes storage, the signed-in student is compared with
 *   the one the page was opened for. Another student: reset() drops all
 *   English data and loads again. No student any more: destroy(), then a
 *   reload lets the existing guard redirect to sign-in.
 *
 * The mock session is only read, never changed.
 */
import { getRuntimeConfig } from '../../../config/env.js';
import { mockSession } from '../../../services/auth/mock-session.js';
import { createEnglishFixtureClient } from './english-fixtures.js';
import { renderEnglishLearnPage } from './english-learn-page.js';

export const ENGLISH_PATH = '/student/learn/english';
export const LEARN_HREF = '#/student/learn';

/** The student header's subject chip on this route (student-layout.js headerSubject). */
export const ENGLISH_HEADER_SUBJECT = Object.freeze({ name: 'English', emoji: '📖' });

/** Who the page was opened for: the mock student session, or null. */
export function mockStudentKey(session = mockSession.get()) {
  if (session?.role !== 'student') return null;
  return JSON.stringify([session.accountId ?? null, session.startedAt ?? null]);
}

function renderNotConnected(doc) {
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const section = el('section', 'learn-page english-learn english-learn--offline');
  section.setAttribute('aria-label', 'English lessons');
  const intro = el('header', 'learn-page__intro');
  intro.append(el('p', 'learn-page__eyebrow', 'LEARN'), el('h1', '', 'English'));
  const panel = el('section', 'learn-selection english-learn__empty');
  panel.setAttribute('data-empty', 'not_connected');
  const back = el('a', 'learn-error__retry english-learn__restart', 'Back to Learn');
  back.href = LEARN_HREF;
  panel.append(
    el('h2', 'english-learn__heading', 'English lessons are not connected yet'),
    el('p', 'learn-empty', 'English lessons will appear here once sign-in is connected.'),
    back,
  );
  section.append(intro, panel);
  return section;
}

/**
 * @param {object} [options] All injectable for tests.
 * @param {Window} [options.window]
 * @param {{ apiMode: string }} [options.config]
 * @param {() => string | null} [options.getStudentKey]
 * @param {() => object} [options.createClient]
 * @param {Document} [options.document]
 * @returns {HTMLElement} the page element (the router's render result).
 */
export function renderEnglishRoute({
  window: win = globalThis.window,
  config = getRuntimeConfig(),
  getStudentKey = mockStudentKey,
  createClient = createEnglishFixtureClient,
  document: doc = globalThis.document,
} = {}) {
  if (config.apiMode !== 'mock') return renderNotConnected(doc);

  const page = renderEnglishLearnPage({ client: createClient(), learnHref: LEARN_HREF, document: doc });
  let studentKey = getStudentKey();
  let active = true;

  const listeners = {
    hashchange: () => leave(),
    pagehide: () => leave({ restoreByReload: true }),
    visibilitychange: () => { if (doc?.visibilityState !== 'hidden') checkStudent(); },
    focus: () => checkStudent(),
    storage: () => checkStudent(),
  };
  const targets = { visibilitychange: doc };

  function detach() {
    for (const [type, listener] of Object.entries(listeners)) {
      (targets[type] ?? win)?.removeEventListener(type, listener);
    }
  }

  function leave({ restoreByReload = false } = {}) {
    if (!active) return;
    active = false;
    detach();
    page.destroy();
    if (restoreByReload) {
      // Only a back/forward-cache restore (persisted) reloads, and only once.
      const restore = (event) => {
        if (!event.persisted) return;
        win.removeEventListener('pageshow', restore);
        win.location.reload();
      };
      win?.addEventListener('pageshow', restore);
    }
  }

  function checkStudent() {
    if (!active) return;
    const current = getStudentKey();
    if (current === studentKey) return;
    if (current === null) {
      leave();
      win?.location.reload();
      return;
    }
    studentKey = current;
    page.reset();
  }

  for (const [type, listener] of Object.entries(listeners)) {
    (targets[type] ?? win)?.addEventListener(type, listener);
  }
  return page.element;
}
