import { renderEmptyScreen } from '../shared/components/empty-screen.js';
import { renderParentLayout } from '../shared/layouts/parent-layout.js';
import { renderStudentLayout } from '../shared/layouts/student-layout.js';
import { renderLearnHub } from '../features/learn/learn-hub.js';
import { ENGLISH_HEADER_SUBJECT, ENGLISH_PATH, renderEnglishRoute } from '../features/learn/english/english-route.js';
import { renderTodayPage } from '../features/today/today-page.js';
import { renderCognitivePage } from '../features/games/cognitive-page.js';
import { MEMORY_SEQUENCE_PATH, renderMemorySequencePage } from '../features/games/memory-sequence-page.js';
import { ADAPTIVE_TRAINING_PATH, renderAdaptiveTrainingPage } from '../features/games/adaptive-training-page.js';
import { ADDITION_PATH, renderAdditionPage } from '../features/games/addition-page.js';
import { MINDFULNESS_PATH, renderMindfulnessPage } from '../features/games/mindfulness-page.js';
import { PRANAYAMA_EXERCISES, renderPranayamaPage } from '../features/games/pranayama-page.js';
import { SCHULTE_TABLE_PATH, renderSchulteTablePage } from '../features/games/schulte-table-page.js';
import { COGNITIVE_GAMES } from '../features/games/cognitive-games.js';
import { renderCognitiveGamePage } from '../features/games/cognitive-game-page.js';
import { renderRanksPage } from '../features/leaderboard/ranks-page.js';
import { renderProgressPage } from '../features/progress/progress-page.js';
import { renderShopPage } from '../features/shop/shop-page.js';
import { renderProfilePage } from '../features/profile/profile-page.js';
import { renderSubscriptionPage } from '../features/subscriptions/subscription-page.js';
import { renderFeaturePage } from '../shared/components/feature-page.js';

export const studentPages = [
  { path: '/student/today', label: 'Today' },
  { path: '/student/learn', label: 'Learn' },
  { path: '/student/cognitive', label: 'Cognitive' },
  { path: '/student/ranks', label: 'Ranks' },
  { path: '/student/progress', label: 'Progress' },
  { path: '/student/shop', label: 'Shop' },
  { path: '/student/profile', label: 'Profile' },
  { path: '/student/subscription', label: 'Subscription' },
];

/**
 * Playable games opened from inside a section rather than from a nav tab.
 * `tab` is the bottom-nav tab that stays highlighted while the game is open.
 */
export const studentGamePages = [
  { path: MEMORY_SEQUENCE_PATH, label: 'Memory Sequence', tab: '/student/cognitive', render: renderMemorySequencePage },
  { path: ADAPTIVE_TRAINING_PATH, label: 'Adaptive Training', tab: '/student/cognitive', render: renderAdaptiveTrainingPage },
  { path: ADDITION_PATH, label: 'Addition', tab: '/student/cognitive', render: renderAdditionPage },
  { path: MINDFULNESS_PATH, label: 'Mindfulness', tab: '/student/cognitive', render: renderMindfulnessPage },
  { path: SCHULTE_TABLE_PATH, label: 'Schulte Table', tab: '/student/cognitive', render: renderSchulteTablePage },
  // The approved standalone games that share one page (cognitive-games.js).
  ...COGNITIVE_GAMES.map((game) => ({
    path: game.path,
    label: game.name,
    tab: '/student/cognitive',
    render: () => renderCognitiveGamePage(game),
  })),
  // The six Pranayama breathing exercises (Cognitive games → Breathing exercises).
  ...PRANAYAMA_EXERCISES.map((exercise) => ({
    path: exercise.path,
    label: exercise.name,
    tab: '/student/cognitive',
    render: () => renderPranayamaPage(exercise),
  })),
];

/**
 * Learn sections opened from the Learn tab. They keep the normal student shell
 * (header, demo note, bottom nav) with the Learn tab current.
 */
export const studentLearnPages = [
  {
    path: ENGLISH_PATH,
    label: 'English',
    tab: '/student/learn',
    section: true,
    headerSubject: ENGLISH_HEADER_SUBJECT,
    render: renderEnglishRoute,
  },
];

export const parentPages = [
  { path: '/parent/overview', label: 'Overview' },
  { path: '/parent/children', label: 'Children' },
  { path: '/parent/progress', label: 'Progress' },
  { path: '/parent/subscription', label: 'Subscription' },
];

/** Student page renderers (mock data only; see shared/state/student-store.js). */
const studentRenderers = {
  '/student/today': renderTodayPage,
  '/student/learn': renderLearnHub,
  '/student/cognitive': renderCognitivePage,
  '/student/ranks': renderRanksPage,
  '/student/progress': renderProgressPage,
  '/student/shop': renderShopPage,
  '/student/profile': renderProfilePage,
  '/student/subscription': renderSubscriptionPage,
};

const parentShellContent = {
  '/parent/overview': {
    description: 'A separate home for parent account setup and child links.',
    emptyMessage: 'No linked children are available in this mock account.',
    action: { label: 'View children', href: '#/parent/children' },
  },
  '/parent/children': {
    description: 'Manage parent-child links from the parent application.',
    emptyMessage: 'No children are linked yet. Start the mock link and consent flow to continue.',
    action: { label: 'Connect a child', href: './src/features/auth/parent-setup.html?mode=link' },
  },
  '/parent/progress': {
    description: 'Parent-facing summaries for linked children.',
    emptyMessage: 'No child progress is available in this mock account.',
  },
  '/parent/subscription': {
    description: 'Parent account subscription information.',
    emptyMessage: 'There is no subscription information in this Phase 1 shell.',
  },
};

function renderLanding() {
  const main = document.createElement('main');
  main.className = 'landing';

  const heading = document.createElement('h1');
  heading.textContent = 'Dinsii development foundation';

  const description = document.createElement('p');
  description.textContent = 'Choose an application shell. No database is connected.';

  const links = document.createElement('div');
  links.className = 'landing__links';
  for (const [label, href] of [
    ['Student app', '#/student/today'],
    ['Parent app', '#/parent/overview'],
  ]) {
    const link = document.createElement('a');
    link.className = 'button-link';
    link.href = href;
    link.textContent = label;
    links.append(link);
  }

  const prototypes = document.createElement('p');
  prototypes.className = 'landing__prototypes';
  prototypes.append('Standalone prototypes: ');

  for (const [label, href] of [
    ['Login', './src/features/auth/login-ui.html'],
    ['Onboarding', './src/features/onboarding/get-detailes-ui.html'],
  ]) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    prototypes.append(link);
    if (label === 'Login') {
      prototypes.append(' · ');
    }
  }

  main.append(heading, description, links, prototypes);
  return main;
}

function renderNotFound() {
  return renderEmptyScreen({
    title: 'Page not found',
    description: 'Choose a page from the application navigation.',
  });
}

export const appRoutes = [
  {
    path: '/',
    render: renderLanding,
  },
  ...studentPages.map((page) => ({
    ...page,
    audience: 'student',
    render: () => renderStudentLayout(page, studentRenderers[page.path]()),
  })),
  ...studentGamePages.map(({ render, ...page }) => ({
    ...page,
    audience: 'student',
    render: () => renderStudentLayout(page, render()),
  })),
  ...studentLearnPages.map(({ render, ...page }) => ({
    ...page,
    audience: 'student',
    render: () => renderStudentLayout(page, render()),
  })),
  ...parentPages.map((page) => ({
    ...page,
    audience: 'parent',
    render: () => renderParentLayout(page, renderFeaturePage({
      title: page.label,
      ...parentShellContent[page.path],
    })),
  })),
  {
    path: '*',
    render: renderNotFound,
  },
];

export function resolveRoute(path, routes = appRoutes) {
  return routes.find((route) => route.path === path)
    ?? routes.find((route) => route.path === '*')
    ?? null;
}
