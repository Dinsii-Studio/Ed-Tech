/**
 * Learn tab: the gamified chapter trail on top, and the existing published-content
 * catalog (board → class → subject → chapter → lesson) below, unchanged.
 */
import { renderLearnJourney } from './learn-journey.js';
import { renderLearnPage } from './learn-page.js';
import { el } from '../../shared/components/ui.js';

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
  hub.append(renderLearnJourney(), catalog);
  return hub;
}
