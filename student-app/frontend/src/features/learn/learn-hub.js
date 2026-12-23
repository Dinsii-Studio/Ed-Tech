/**
 * Learn tab: the gamified chapter trail on top, a link to the English lessons
 * (#/student/learn/english), and the existing published-content catalog
 * (board → class → subject → chapter → lesson) below, unchanged.
 */
import { renderLearnJourney } from './learn-journey.js';
import { renderLearnPage } from './learn-page.js';
import { el } from '../../shared/components/ui.js';

function renderEnglishEntry() {
  const link = el('a', 'learn-hub__english');
  link.href = '#/student/learn/english';
  const icon = el('span', 'learn-hub__english-icon', '📖');
  icon.setAttribute('aria-hidden', 'true');
  const body = el('span', 'learn-hub__english-body');
  body.append(
    el('span', 'learn-hub__english-title', 'English lessons'),
    el('span', 'learn-hub__english-text', 'Chapters, key points and practice questions (sample lessons).'),
  );
  const arrow = el('span', 'learn-hub__english-arrow', '→');
  arrow.setAttribute('aria-hidden', 'true');
  link.append(icon, body, arrow);
  return link;
}

export function renderLearnHub(options) {
  const hub = el('div', 'learn-hub');
  const catalog = el('section', 'learn-hub__catalog');
  catalog.setAttribute('aria-labelledby', 'learn-hub-catalog-title');
  const heading = el('h2', 'learn-hub__heading', '📚 Browse full lessons');
  heading.id = 'learn-hub-catalog-title';
  catalog.append(
    heading,
    el('p', 'ds-muted', 'Videos, key points, practice quizzes and Q&A from the published catalog (sample CBSE Class 8 Mathematics).'),
    renderLearnPage(options),
  );
  hub.append(renderLearnJourney(), renderEnglishEntry(), catalog);
  return hub;
}
