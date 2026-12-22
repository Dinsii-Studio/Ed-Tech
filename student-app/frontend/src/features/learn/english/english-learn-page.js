/**
 * English learning screens (API-01 v2 learner reads).
 *
 *   chapters  English landing: subject, then its ordered chapter list
 *   lessons   the selected chapter's ordered lesson list
 *   lesson    lesson detail with previous/next inside the selected chapter
 *
 * The page receives an english-reads.js client and never creates tokens,
 * sessions or requests of its own. Learner data lives only in this page's
 * closure: nothing is written to browser storage or the student store, and
 * reset()/destroy() drop it (logout, account switch, leaving).
 * Questions are read-only. A video is embedded only when english-video.js
 * reports it available, and only after the student presses Play: the iframe
 * then loads the validated embed URL with VIDEO_FRAME_POLICY (sandboxed, no
 * autoplay, origin-only referrer). Nothing contacts a provider before that.
 *
 * Accessibility: after a screen change the student started, focus moves to
 * the new screen heading (tabindex="-1"); the first render never moves focus.
 * One visually hidden role="status" line announces each screen, errors use
 * role="alert", and the content area is aria-busy while a read is running.
 *
 * Mounted by english-route.js (#/student/learn/english).
 */
import {
  ENGLISH_UI_ERROR,
  RETRIES_USED_MESSAGE,
  adjacentLessons,
  chapterListView,
  conceptListView,
  errorState,
  lessonView,
  retryAllowed,
  selectEnglishSubject,
} from './english-learn-model.js';
import { VIDEO_FRAME_POLICY, isApprovedEmbedUrl } from './english-video.js';

const SCREENS = Object.freeze({ CHAPTERS: 'chapters', LESSONS: 'lessons', LESSON: 'lesson' });

/** Errors after which no learner data may stay on screen or in memory. */
const ACCESS_LOST = new Set([
  ENGLISH_UI_ERROR.SIGN_IN_REQUIRED,
  ENGLISH_UI_ERROR.CONSENT_REQUIRED,
  ENGLISH_UI_ERROR.ACCOUNT_SUSPENDED,
  ENGLISH_UI_ERROR.RESTRICTED,
]);

const PROVIDER_NAMES = Object.freeze({ youtube: 'YouTube', vimeo: 'Vimeo' });
const LOADING_MESSAGE = 'Loading English lessons…';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * @param {object} options
 * @param {object} options.client createEnglishReadsClient() result (or a test double
 *   with listSubjects, listChapters, listChapterConcepts and getConcept).
 * @param {() => void} [options.onSignInRequired] Shown as a "Sign in" action on
 *   401. Omitted until real authentication exists.
 * @param {string} [options.learnHref] Link for the "Learn" breadcrumb (a
 *   same-document hash such as "#/student/learn"). Plain text when omitted.
 * @param {Document} [options.document] Injected for tests.
 * @returns {{ element: HTMLElement, reset: () => void, destroy: () => void }}
 */
export function renderEnglishLearnPage({
  client,
  onSignInRequired,
  learnHref,
  document: doc = globalThis.document,
} = {}) {
  for (const method of ['listSubjects', 'listChapters', 'listChapterConcepts', 'getConcept']) {
    if (typeof client?.[method] !== 'function') {
      throw new TypeError(`The English page needs a client with ${method}().`);
    }
  }
  if (onSignInRequired !== undefined && typeof onSignInRequired !== 'function') {
    throw new TypeError('onSignInRequired must be a function.');
  }
  if (learnHref !== undefined && (typeof learnHref !== 'string' || !/^#\/[\w/-]*$/.test(learnHref))) {
    throw new TypeError('learnHref must be a same-document hash route such as "#/student/learn".');
  }

  // --- state -----------------------------------------------------------------
  let state;
  let destroyed = false;
  let requestId = 0;
  let controller = null;
  let retries = 0;
  let lastLoad = null;
  /** Set by a student's action; the next rendered screen heading takes focus. */
  let focusNextHeading = false;
  /** The heading of the screen currently being built. */
  let screenHeading = null;

  // --- tiny DOM helpers (same shape as the other Learn modules) -------------
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  };
  /** A button whose action is a screen change the student started. */
  const actionButton = (label, className, onClick) => {
    const node = el('button', className, label);
    node.type = 'button';
    node.addEventListener('click', () => {
      if (destroyed) return;
      focusNextHeading = true;
      onClick();
    });
    return node;
  };
  /** The screen heading: focusable by script only, never in the tab order. */
  const heading = (text) => {
    const node = el('h2', 'english-learn__heading', text);
    node.tabIndex = -1;
    screenHeading = node;
    return node;
  };

  const page = el('section', 'learn-page english-learn');
  page.setAttribute('aria-label', 'English lessons');
  const intro = el('header', 'learn-page__intro');
  const status = el('p', 'ds-visually-hidden english-learn__status');
  status.setAttribute('role', 'status');
  const content = el('div', 'learn-page__content');
  content.setAttribute('aria-busy', 'false');
  page.append(intro, status, content);

  function clearData() {
    state = {
      screen: SCREENS.CHAPTERS,
      subject: null,
      chapters: null,
      chapter: null,
      lessons: null,
      lessonItem: null,
      lesson: null,
    };
  }
  clearData();

  function announce(message) {
    status.textContent = message;
  }

  /** Replaces the screen content, then focuses its heading after a student action. */
  function showScreen(node, message) {
    renderIntro();
    content.setAttribute('aria-busy', 'false');
    content.replaceChildren(node);
    announce(message);
    if (focusNextHeading && screenHeading) {
      focusNextHeading = false;
      screenHeading.focus();
    }
  }

  // --- requests --------------------------------------------------------------

  function cancelRequest() {
    requestId += 1;
    controller?.abort();
    controller = null;
  }

  /**
   * Runs one read for the current screen. A newer load, reset() or destroy()
   * aborts it, and its late result is ignored, so stale data never wins.
   */
  async function load(task, { isRetry = false } = {}) {
    if (destroyed) return;
    cancelRequest();
    if (!isRetry) retries = 0;
    lastLoad = task;
    screenHeading = null;
    const current = requestId;
    controller = new AbortController();
    const { signal } = controller;
    renderIntro();
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(el('p', 'learn-loading', LOADING_MESSAGE));
    announce(LOADING_MESSAGE);
    try {
      const render = await task(signal);
      if (destroyed || current !== requestId) return;
      controller = null;
      retries = 0;
      render();
    } catch (error) {
      if (destroyed || current !== requestId) return;
      controller = null;
      showError(errorState(error));
    }
  }

  function retry() {
    if (!lastLoad) return;
    retries += 1;
    load(lastLoad, { isRetry: true });
  }

  // --- screens ---------------------------------------------------------------

  function openChapters() {
    state.screen = SCREENS.CHAPTERS;
    state.chapter = null;
    state.lessons = null;
    state.lessonItem = null;
    state.lesson = null;
    load(async (signal) => {
      const selection = selectEnglishSubject(await client.listSubjects({ signal }));
      if (selection.status !== 'ready') {
        state.subject = null;
        state.chapters = null;
        return () => showEmpty(selection);
      }
      const chapters = chapterListView(await client.listChapters(selection.subject.id, { signal }));
      return () => {
        state.subject = selection.subject;
        state.chapters = chapters;
        if (chapters.status !== 'ready') {
          showEmpty(chapters);
          return;
        }
        showScreen(renderChapterList(chapters), `English: ${plural(chapters.chapters.length, 'chapter')}`);
      };
    });
  }

  function openChapter(chapter) {
    state.screen = SCREENS.LESSONS;
    state.chapter = chapter;
    state.lessons = null;
    state.lessonItem = null;
    state.lesson = null;
    load(async (signal) => {
      const lessons = conceptListView(await client.listChapterConcepts(chapter.id, { signal }));
      return () => {
        state.lessons = lessons;
        if (lessons.status !== 'ready') {
          showEmpty(lessons);
          return;
        }
        showScreen(renderLessonList(lessons), `${chapter.label}: ${plural(lessons.lessons.length, 'lesson')}`);
      };
    });
  }

  function openLesson(item) {
    state.screen = SCREENS.LESSON;
    // A different lesson: the previous lesson's data is dropped before loading.
    state.lessonItem = item;
    state.lesson = null;
    load(async (signal) => {
      const lesson = lessonView(await client.getConcept(item.id, { signal }), { listItem: item });
      return () => {
        state.lesson = lesson;
        showScreen(renderLessonDetail(lesson, item), `${lessonPosition(item) ?? 'Lesson'}: ${lesson.title}`);
      };
    });
  }

  /** "Lesson 2" from the selected chapter's list, or null when not in it. */
  function lessonNumber(item) {
    const lessons = state.lessons?.status === 'ready' ? state.lessons.lessons : [];
    const index = lessons.indexOf(item);
    return index >= 0 ? { index, total: lessons.length } : null;
  }

  function lessonPosition(item) {
    const number = lessonNumber(item);
    return number ? `Lesson ${number.index + 1} of ${number.total}` : null;
  }

  // --- header ----------------------------------------------------------------

  /** Learn / All chapters / Chapter N / Lesson N; none on the landing screen. */
  function renderBreadcrumb() {
    const crumbs = [
      { label: 'Learn', open: null, href: learnHref ?? null, current: false },
      { label: 'All chapters', open: openChapters, current: false },
    ];
    if (state.chapter) {
      crumbs.push({
        label: state.chapter.label,
        open: state.screen === SCREENS.LESSON ? () => openChapter(state.chapter) : null,
        current: state.screen === SCREENS.LESSONS,
      });
    }
    if (state.screen === SCREENS.LESSON && state.lessonItem) {
      const number = lessonNumber(state.lessonItem);
      crumbs.push({ label: number ? `Lesson ${number.index + 1}` : 'Lesson', open: null, current: true });
    }

    const nav = el('nav', 'learn-breadcrumb english-learn__breadcrumb');
    nav.setAttribute('aria-label', 'Breadcrumb');
    const list = el('ol', 'english-learn__crumbs');
    list.setAttribute('role', 'list');
    crumbs.forEach((crumb, index) => {
      const item = el('li', 'english-learn__crumb');
      if (index > 0) {
        const separator = el('span', 'learn-breadcrumb__separator', '/');
        separator.setAttribute('aria-hidden', 'true');
        item.append(separator);
      }
      if (crumb.href) {
        const link = el('a', 'learn-breadcrumb__link english-learn__crumb-link', crumb.label);
        link.href = crumb.href;
        item.append(link);
      } else if (crumb.open) {
        item.append(actionButton(crumb.label, 'learn-breadcrumb__link', crumb.open));
      } else if (crumb.current) {
        const current = el('span', 'learn-breadcrumb__current', crumb.label);
        current.setAttribute('aria-current', 'page');
        item.append(current);
      } else {
        item.append(el('span', 'english-learn__crumb-text', crumb.label));
      }
      list.append(item);
    });
    nav.append(list);
    return nav;
  }

  function renderIntro() {
    const parts = [el('p', 'learn-page__eyebrow', 'LEARN'), el('h1', '', 'English')];
    if (state.screen !== SCREENS.CHAPTERS) parts.push(renderBreadcrumb());
    intro.replaceChildren(...parts);
  }

  // --- sections --------------------------------------------------------------

  function selectionSection(title, description) {
    const section = el('section', 'learn-selection');
    section.append(heading(title), el('p', 'learn-selection__description', description));
    return section;
  }

  function renderChapterList(view) {
    const section = selectionSection('Choose a chapter', 'Pick a chapter to see its lessons.');
    const list = el('div', 'learn-card-list');
    for (const chapter of view.chapters) {
      const card = actionButton('', 'learn-card english-learn__chapter', () => openChapter(chapter));
      card.append(el('span', 'learn-card__title', chapter.label));
      card.append(el('span', 'learn-card__description', plural(chapter.lessonCount, 'lesson')));
      list.append(card);
    }
    section.append(list);
    return section;
  }

  function renderLessonList(view) {
    const section = selectionSection(view.chapter.label, 'Lessons in this chapter, in order.');
    const list = el('div', 'learn-card-list');
    view.lessons.forEach((item, index) => {
      const card = actionButton('', 'learn-card english-learn__lesson', () => openLesson(item));
      card.append(el('span', 'learn-card__title', item.label));
      const details = [`Lesson ${index + 1} of ${view.lessons.length}`, item.minutesLabel].filter(Boolean);
      card.append(el('span', 'learn-card__description', details.join(' · ')));
      list.append(card);
    });
    section.append(list);
    return section;
  }

  function renderVideo(video, lessonTitle) {
    const section = el('section', 'learn-player english-learn__video');
    section.setAttribute('data-video-state', video.status);
    section.append(el('h3', '', 'Video lesson'));
    if (video.status !== 'available') {
      section.append(el('p', 'learn-empty', video.message));
      return section;
    }
    const details = [PROVIDER_NAMES[video.provider], video.durationLabel].filter(Boolean).join(' · ');
    const stage = el('div', 'english-learn__video-stage');
    const play = el('button', 'english-learn__play');
    play.type = 'button';
    // Starts with the visible text (WCAG 2.5.3 label in name), then the lesson context.
    play.setAttribute('aria-label', `Play video: ${lessonTitle}${details ? ` (${details})` : ''}`);
    const icon = el('span', 'english-learn__play-icon', '▶');
    icon.setAttribute('aria-hidden', 'true');
    play.append(icon, el('span', 'english-learn__play-label', 'Play video'));
    play.addEventListener('click', () => {
      if (destroyed) return;
      const frame = videoFrame(video);
      if (!frame) {
        stage.replaceChildren(el('p', 'learn-empty', 'The video for this lesson is not available right now.'));
        section.setAttribute('data-video-state', 'unavailable');
        return;
      }
      stage.replaceChildren(frame);
      section.setAttribute('data-video-state', 'playing');
      frame.focus();
    });
    stage.append(play);
    section.append(
      stage,
      el('p', 'learn-player__status', details),
      el('p', 'learn-player__notice english-learn__video-note', `The video opens from ${PROVIDER_NAMES[video.provider]} when you press Play.`),
    );
    return section;
  }

  /**
   * The player iframe, or null if the URL is not on an approved origin. The URL
   * comes only from english-video.js and is checked again here before use.
   */
  function videoFrame(video) {
    if (!isApprovedEmbedUrl(video.embedUrl)) return null;
    const frame = el('iframe', 'english-learn__frame');
    frame.setAttribute('title', `Video lesson from ${PROVIDER_NAMES[video.provider]}`);
    frame.setAttribute('sandbox', VIDEO_FRAME_POLICY.sandbox);
    frame.setAttribute('allow', VIDEO_FRAME_POLICY.allow);
    frame.setAttribute('referrerpolicy', VIDEO_FRAME_POLICY.referrerPolicy);
    frame.setAttribute('allowfullscreen', '');
    frame.setAttribute('loading', 'lazy');
    frame.setAttribute('src', video.embedUrl);
    return frame;
  }

  function renderKeyPoints(lesson) {
    const section = el('section', 'learn-lesson__section english-learn__key-points');
    section.append(el('h3', '', 'Key points'));
    if (lesson.keyPoints.length === 0) {
      section.append(el('p', 'learn-empty', 'Key points for this lesson are not ready yet.'));
      return section;
    }
    const list = el('ul', 'learn-key-points');
    for (const point of lesson.keyPoints) list.append(el('li', '', point));
    section.append(list);
    return section;
  }

  /** Prompts and options as plain text: no inputs, no selection, no answers. */
  function renderQuestions(lesson) {
    const section = el('section', 'learn-lesson__section english-learn__questions');
    section.append(el('h3', '', 'Practice questions'));
    if (lesson.questions.length === 0) {
      section.append(el('p', 'learn-empty', 'Questions for this lesson are not ready yet.'));
      return section;
    }
    section.append(el('p', 'learn-selection__description', 'Read each question and think about your answer.'));
    const list = el('ol', 'english-learn__question-list');
    // Bullets are removed by CSS; role="list" keeps list semantics in every screen reader.
    list.setAttribute('role', 'list');
    for (const question of lesson.questions) {
      const item = el('li', 'english-learn__question');
      item.append(
        el('p', 'english-learn__question-number', `Question ${question.number}`),
        el('p', 'english-learn__prompt', question.prompt),
      );
      if (question.options.length > 0) {
        const options = el('ul', 'english-learn__options');
        options.setAttribute('role', 'list');
        for (const option of question.options) {
          options.append(el('li', 'english-learn__option', `${option.marker}. ${option.text}`));
        }
        item.append(options);
      }
      list.append(item);
    }
    section.append(list);
    return section;
  }

  /** "← Lesson title" visibly, "Previous lesson: Lesson title" for screen readers. */
  function navButton(direction, item) {
    const isPrevious = direction === 'previous';
    const node = actionButton('', `english-learn__nav-button english-learn__${direction}`, () => openLesson(item));
    node.setAttribute('aria-label', `${isPrevious ? 'Previous' : 'Next'} lesson: ${item.label}`);
    const arrow = el('span', 'english-learn__arrow', isPrevious ? '←' : '→');
    arrow.setAttribute('aria-hidden', 'true');
    const label = el('span', 'english-learn__nav-label', item.label);
    if (isPrevious) node.append(arrow, label);
    else node.append(label, arrow);
    return node;
  }

  function renderLessonNav(item) {
    const { previous, next } = adjacentLessons(state.lessons, item.id);
    const nav = el('nav', 'english-learn__lesson-nav');
    nav.setAttribute('aria-label', 'Lessons in this chapter');
    if (previous) nav.append(navButton('previous', previous));
    nav.append(actionButton('All lessons', 'english-learn__nav-button english-learn__all', () => openChapter(state.chapter)));
    if (next) nav.append(navButton('next', next));
    return nav;
  }

  function renderLessonDetail(lesson, item) {
    const article = el('article', 'learn-lesson english-learn__detail');
    const position = lessonPosition(item);
    article.append(
      el('p', 'learn-page__eyebrow', [position, state.chapter.label, lesson.minutesLabel].filter(Boolean).join(' · ')),
      heading(lesson.title),
    );
    if (lesson.summary) article.append(el('p', 'learn-lesson__description', lesson.summary));
    article.append(renderVideo(lesson.video, lesson.title));
    if (lesson.empty) {
      article.append(renderEmptySection(lesson.empty, { restart: false, asScreen: false }));
    } else {
      article.append(renderKeyPoints(lesson), renderQuestions(lesson));
    }
    article.append(renderLessonNav(item));
    return article;
  }

  // --- empty and error states -----------------------------------------------

  /**
   * @param {object} empty an empty state from the model.
   * @param {object} [options]
   * @param {boolean} [options.restart] offer "Back to chapters".
   * @param {boolean} [options.asScreen] false when shown inside a lesson, whose
   *   own title is the screen heading.
   */
  function renderEmptySection(empty, {
    restart = state.screen !== SCREENS.CHAPTERS,
    asScreen = true,
  } = {}) {
    const section = el('section', 'learn-selection english-learn__empty');
    section.setAttribute('data-empty', empty.kind);
    section.append(
      asScreen ? heading(empty.title) : el('h3', '', empty.title),
      el('p', 'learn-empty', empty.message),
    );
    if (restart) {
      section.append(actionButton('Back to chapters', 'learn-error__retry english-learn__restart', openChapters));
    }
    return section;
  }

  function showEmpty(empty) {
    showScreen(renderEmptySection(empty), empty.title);
  }

  function showError(failure) {
    if (failure === null) return;
    if (ACCESS_LOST.has(failure.kind)) {
      clearData();
      lastLoad = null;
    } else if (failure.clearContent) {
      if (state.screen === SCREENS.LESSON) state.lesson = null;
      if (state.screen === SCREENS.LESSONS) state.lessons = null;
      if (state.screen === SCREENS.CHAPTERS) state.chapters = null;
    }
    const panel = el('section', 'learn-error english-learn__error');
    panel.setAttribute('role', 'alert');
    panel.setAttribute('data-error', failure.kind);
    const canRetryNow = retryAllowed(failure, retries);
    // Never ask the student to "try again" once the button is gone.
    const message = failure.canRetry && !canRetryNow ? RETRIES_USED_MESSAGE : failure.message;
    panel.append(heading(failure.title), el('p', '', message));
    if (canRetryNow) {
      panel.append(actionButton('Try again', 'learn-error__retry english-learn__retry', retry));
    }
    if (failure.action === 'restart') {
      panel.append(actionButton('Back to chapters', 'learn-error__retry english-learn__restart', openChapters));
    }
    // Access lost: the student cannot continue here, so offer a clear way out.
    // (No Sign in action until the centralized auth contract exists.)
    if (ACCESS_LOST.has(failure.kind) && learnHref) {
      const back = el('a', 'learn-error__retry english-learn__back', 'Back to Learn');
      back.href = learnHref;
      panel.append(back);
    }
    if (failure.action === 'sign_in' && onSignInRequired) {
      const signIn = el('button', 'learn-error__retry english-learn__sign-in', 'Sign in');
      signIn.type = 'button';
      signIn.addEventListener('click', () => onSignInRequired());
      panel.append(signIn);
    }
    // The alert announces the error; the status line is cleared to avoid repeating it.
    showScreen(panel, '');
  }

  /** The last read, kept only for "Try again". Exposed for tests. */
  function hasPendingRetry() {
    return lastLoad !== null;
  }

  // --- lifecycle -------------------------------------------------------------

  /** Drops all learner data and starts again (account switch or new session). */
  function reset() {
    if (destroyed) return;
    cancelRequest();
    clearData();
    focusNextHeading = false;
    openChapters();
  }

  /** Cancels any request and removes all learner data (leaving the page). */
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelRequest();
    clearData();
    lastLoad = null;
    focusNextHeading = false;
    intro.replaceChildren();
    status.textContent = '';
    content.setAttribute('aria-busy', 'false');
    content.replaceChildren();
  }

  openChapters();
  return Object.freeze({ element: page, reset, destroy, hasPendingRetry });
}
