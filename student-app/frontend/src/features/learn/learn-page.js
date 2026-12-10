import { contentApi } from '../../services/api/content-api.js';
import { learningApi } from '../../services/api/learning-api.js';
import { contentReviewNotice } from './content-data.js';
import { renderQuizPanel } from './quiz-panel.js';
import { renderVideoPlayer } from './video-player.js';

const steps = ['boards', 'classes', 'subjects', 'chapters', 'concepts', 'lesson'];
const selectionKeys = ['board', 'classLevel', 'subject', 'chapter', 'concept'];

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function createButton(label, className, onClick) {
  const button = createElement('button', className, label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function renderBreadcrumb(state, goTo) {
  const nav = createElement('nav', 'learn-breadcrumb');
  nav.setAttribute('aria-label', 'Learning path');
  const crumbs = [
    state.board && { label: state.board.name, target: 'classes' },
    state.classLevel && { label: `Class ${state.classLevel.level}`, target: 'subjects' },
    state.subject && { label: state.subject.name, target: 'chapters' },
    state.chapter && { label: state.chapter.title, target: 'concepts' },
    state.concept && { label: state.concept.lessonTitle, target: 'lesson' },
  ].filter(Boolean);

  nav.append(createButton('Learning path', 'learn-breadcrumb__link', () => goTo('boards')));
  for (const crumb of crumbs) {
    const separator = createElement('span', 'learn-breadcrumb__separator', '/');
    separator.setAttribute('aria-hidden', 'true');
    nav.append(separator, createButton(crumb.label, 'learn-breadcrumb__link', () => goTo(crumb.target)));
  }
  return nav;
}

function renderIntro(state, goTo) {
  const intro = createElement('header', 'learn-page__intro');
  intro.append(
    createElement('p', 'learn-page__eyebrow', 'STUDENT LEARNING'),
    createElement('h1', '', 'Learn'),
    createElement('p', 'learn-page__description', 'Choose a board and class to explore published lessons.'),
    createElement('p', 'learn-page__review-notice', contentReviewNotice),
    renderBreadcrumb(state, goTo),
  );
  return intro;
}

function renderSelectionList({ title, description, items, label, onSelect }) {
  const section = createElement('section', 'learn-selection');
  section.setAttribute('aria-labelledby', 'learn-selection-title');
  const heading = createElement('h2', '', title);
  heading.id = 'learn-selection-title';
  section.append(
    heading,
    createElement('p', 'learn-selection__description', description),
  );

  if (items.length === 0) {
    section.append(createElement(
      'p',
      'learn-empty',
      'No published content is available for this selection yet. Try another board or class.',
    ));
    return section;
  }

  const list = createElement('div', 'learn-card-list');
  for (const item of items) {
    const button = createButton('', 'learn-card', () => onSelect(item));
    button.append(
      createElement('span', 'learn-card__title', label(item)),
    );
    if (item.description) {
      button.append(createElement('span', 'learn-card__description', item.description));
    }
    if (item.reviewStatus === 'sample-pending-academic-review') {
      button.append(createElement('span', 'learn-card__badge', 'Sample · pending review'));
    }
    list.append(button);
  }
  section.append(list);
  return section;
}

function renderActivities(container, activities) {
  container.replaceChildren(createElement('h3', '', 'Recent learning activity'));
  if (activities.length === 0) {
    container.append(createElement('p', 'learn-empty', 'Your activity for this concept will appear here.'));
    return;
  }
  const list = createElement('ul', 'learn-activity-list');
  for (const activity of activities) {
    let summary;
    if (activity.type === 'quiz-submitted') {
      summary = `${activity.difficulty} quiz · ${activity.scorePercent}% (${activity.correctCount}/${activity.questionCount})`;
    } else if (activity.type === 'video-completed') {
      summary = 'Video lesson completed';
    } else {
      summary = `Video progress · ${activity.progressPercent}%`;
    }
    list.append(createElement(
      'li',
      '',
      `${summary} · ${new Date(activity.occurredAt).toLocaleString()}`,
    ));
  }
  container.append(list);
}

function renderLesson({ lesson, progress, activities }, learning) {
  const section = createElement('article', 'learn-lesson');
  const concept = lesson.concept;
  const activitySection = createElement('section', 'learn-lesson__section learn-activity');
  const refreshActivities = async () => {
    try {
      renderActivities(activitySection, await learning.getActivities(concept.id));
    } catch (error) {
      renderActivities(activitySection, []);
      activitySection.append(createElement('p', 'learn-activity__error', `Activity could not be refreshed: ${error.message}`));
    }
  };
  section.append(
    createElement('span', 'learn-card__badge', 'Sample content · pending academic review'),
    createElement('h2', '', concept.lessonTitle),
    createElement('p', 'learn-lesson__description', concept.description),
  );

  section.append(renderVideoPlayer({
    lesson: lesson.videoLesson,
    initialProgress: progress.videoProgress,
    api: learning,
    onActivityUpdate: refreshActivities,
  }));

  const mastery = createElement('section', 'learn-mastery');
  mastery.setAttribute('aria-live', 'polite');
  const renderMastery = (value) => {
    mastery.replaceChildren(
      createElement('h3', '', 'Concept mastery'),
      createElement('p', '', value.questionCount === 0
        ? 'Complete a quiz to assess your mastery.'
        : `${value.masteryPercent}% · ${value.level} · ${value.quizAttempts} quiz attempt${value.quizAttempts === 1 ? '' : 's'}`),
      createElement('p', 'learn-mastery__detail', 'Mastery is calculated from correct answers across submitted quizzes. Video progress is tracked separately.'),
    );
  };
  renderMastery(progress.mastery);
  section.append(mastery);

  const points = createElement('section', 'learn-lesson__section');
  points.append(createElement('h3', '', 'Key points'));
  const pointList = createElement('ul', 'learn-key-points');
  for (const point of lesson.keyPoints) {
    pointList.append(createElement('li', '', point));
  }
  points.append(pointList);
  section.append(points);

  renderActivities(activitySection, activities);
  section.append(activitySection);

  section.append(renderQuizPanel({
    conceptId: concept.id,
    api: learning,
    onMastery: renderMastery,
    onActivityUpdate: refreshActivities,
  }));

  const qa = createElement('section', 'learn-lesson__section');
  qa.append(
    createElement('h3', '', 'Questions and answers'),
    createElement('p', 'learn-selection__description', `${lesson.questions.length} sample questions`),
  );
  const questionList = createElement('div', 'learn-qa-list');
  for (const [index, item] of lesson.questions.entries()) {
    const details = createElement('details', 'learn-qa');
    const summary = createElement('summary', '', `${index + 1}. ${item.question}`);
    details.append(summary, createElement('p', 'learn-qa__answer', item.answer));
    questionList.append(details);
  }
  qa.append(questionList);
  section.append(qa);

  const languageSection = createElement('section', 'learn-lesson__section');
  languageSection.append(createElement('h3', '', 'Languages'));
  const languages = createElement('ul', 'learn-languages');
  for (const language of lesson.languages) {
    const status = language.translationStatus === 'available'
      ? 'content available'
      : 'translation pending';
    languages.append(createElement(
      'li',
      '',
      `${language.name} (${language.nativeName}) — ${status}`,
    ));
  }
  languageSection.append(languages);
  section.append(languageSection);
  return section;
}

export function renderLearnPage({ api = contentApi, learning = learningApi } = {}) {
  const page = createElement('section', 'learn-page');
  const state = {
    step: 'boards',
    board: null,
    classLevel: null,
    subject: null,
    chapter: null,
    concept: null,
  };
  let requestId = 0;

  function goTo(step) {
    const targetIndex = steps.indexOf(step);
    if (targetIndex < 0) {
      throw new TypeError(`Unknown learning step: ${step}`);
    }
    state.step = step;
    for (let index = targetIndex; index < selectionKeys.length; index += 1) {
      state[selectionKeys[index]] = null;
    }
    if (step === 'classes' && state.board === null) {
      state.step = 'boards';
    }
    if (step === 'subjects' && state.classLevel === null) {
      state.step = state.board ? 'classes' : 'boards';
    }
    render();
  }

  function select(key, value, nextStep) {
    state[key] = value;
    const nextIndex = steps.indexOf(nextStep);
    for (let index = nextIndex; index < selectionKeys.length; index += 1) {
      state[selectionKeys[index]] = null;
    }
    state.step = nextStep;
    render();
  }

  async function loadItems() {
    switch (state.step) {
      case 'boards':
        return api.getBoards();
      case 'classes':
        return api.getClasses(state.board.id);
      case 'subjects':
        return api.getSubjects({
          boardId: state.board.id,
          classLevel: state.classLevel.level,
        });
      case 'chapters':
        return api.getChapters({
          boardId: state.board.id,
          classLevel: state.classLevel.level,
          subjectId: state.subject.id,
        });
      case 'concepts':
        return api.getConcepts(state.chapter.id);
      case 'lesson': {
        const [lesson, progress, activities] = await Promise.all([
          api.getLesson(state.concept.id),
          learning.getConceptProgress(state.concept.id),
          learning.getActivities(state.concept.id),
        ]);
        return { lesson, progress, activities };
      }
      default:
        throw new TypeError(`Unknown learning step: ${state.step}`);
    }
  }

  function selectItem(item) {
    switch (state.step) {
      case 'boards':
        select('board', item, 'classes');
        break;
      case 'classes':
        select('classLevel', item, 'subjects');
        break;
      case 'subjects':
        select('subject', item, 'chapters');
        break;
      case 'chapters':
        select('chapter', item, 'concepts');
        break;
      case 'concepts':
        select('concept', item, 'lesson');
        break;
      default:
        break;
    }
  }

  async function render() {
    const currentRequestId = ++requestId;
    const content = createElement('div', 'learn-page__content');
    page.replaceChildren(renderIntro(state, goTo), content);
    content.append(createElement('p', 'learn-loading', 'Loading published learning content…'));

    try {
      const result = await loadItems();
      if (currentRequestId !== requestId) {
        return;
      }

      content.replaceChildren();
      if (state.step === 'lesson') {
        content.append(renderLesson(result, learning));
        return;
      }

      const configs = {
        boards: {
          title: 'Choose your board',
          description: 'Select the curriculum board you follow.',
          label: (item) => item.name,
        },
        classes: {
          title: 'Choose your class',
          description: 'Classes 5–10 are available in the catalog.',
          label: (item) => item.name,
        },
        subjects: {
          title: () => `Class ${state.classLevel.level} subjects`,
          description: 'Choose a published subject for this board and class.',
          label: (item) => item.name,
        },
        chapters: {
          title: () => state.subject.name,
          description: 'Choose a chapter to see its concepts and lessons.',
          label: (item) => item.title,
        },
        concepts: {
          title: () => state.chapter.title,
          description: 'Each concept is a lesson. Select one to open its details.',
          label: (item) => item.lessonTitle,
        },
      };
      const config = configs[state.step];
      content.append(renderSelectionList({
        ...config,
        title: typeof config.title === 'function' ? config.title() : config.title,
        items: result,
        onSelect: selectItem,
      }));
    } catch (error) {
      if (currentRequestId !== requestId) {
        return;
      }
      content.replaceChildren();
      const errorPanel = createElement('section', 'learn-error');
      errorPanel.setAttribute('role', 'alert');
      errorPanel.append(
        createElement('h2', '', 'Learning content could not be loaded'),
        createElement('p', '', error.message),
        createButton('Try again', 'learn-error__retry', render),
      );
      content.append(errorPanel);
    }
  }

  render();
  return page;
}
