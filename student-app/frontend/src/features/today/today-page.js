/**
 * Today dashboard: the student's landing page after login. Sections: hero
 * (greeting, daily progress, streak week), current chapter banner, current
 * activity, brain teaser, today's mission and learning journey. All values
 * are mock data from shared/state/student-store.js.
 */
import { renderTodayHero } from './today-hero.js';
import { renderTodayChapter } from './today-chapter.js';
import { renderTodayMission } from './today-mission.js';
import { renderTodayTeaser } from './today-teaser.js';
import { el } from '../../shared/components/ui.js';

export function renderTodayPage() {
  const page = el('section', 'today-page');
  page.setAttribute('aria-labelledby', 'today-heading');
  const mission = renderTodayMission();
  const grid = el('div', 'today-grid');
  grid.append(
    renderTodayChapter(),
    mission.now,
    renderTodayTeaser(),
    mission.goal,
    mission.journey,
  );
  page.append(renderTodayHero(), grid);
  return page;
}
