/**
 * Current chapter banner (prototype `.banner`): the student's subject and
 * chapter with step progress, prev/next chapter arrows, and shortcuts to the
 * chapter list, the subject picker and the Learn trail.
 */
import { journeySteps } from '../learn/journey-data.js';
import { openChapterSheet, openSubjectSheet } from '../../shared/components/pickers.js';
import {
  JOURNEY_STEPS,
  bindToNode,
  getState,
  getSubject,
  isChapterUnlocked,
  setChapter,
} from '../../shared/state/student-store.js';
import { button, el, progressBar, sfx, toast } from '../../shared/components/ui.js';

function arrow(symbol, label, onClick) {
  const node = button(symbol, 'today-chapter__arrow', onClick);
  node.setAttribute('aria-label', label);
  return node;
}

export function renderTodayChapter() {
  const card = el('section', 'today-chapter');
  card.setAttribute('aria-labelledby', 'today-chapter-name');

  const move = (delta) => {
    const target = getState().chapterIndex + delta;
    if (target < 0 || target >= getSubject().chapters.length) return;
    if (!isChapterUnlocked(target)) {
      sfx('lock');
      toast('🔒 Finish the current chapter to unlock the next one');
      return;
    }
    sfx('tap');
    setChapter(target);
  };
  const prev = arrow('‹', 'Previous chapter', () => move(-1));
  const next = arrow('›', 'Next chapter', () => move(1));

  const emoji = el('span', 'today-chapter__emoji');
  emoji.setAttribute('aria-hidden', 'true');
  const eyebrow = el('small', 'today-chapter__eyebrow');
  const name = el('h2', 'today-chapter__name');
  name.id = 'today-chapter-name';
  const bar = progressBar(0, 'Chapter progress', 'ds-bar--light');
  const meta = el('p', 'today-chapter__meta');
  const text = el('div', 'today-chapter__text');
  text.append(eyebrow, name, bar, meta);

  const banner = el('div', 'today-chapter__banner');
  banner.append(prev, emoji, text, next);

  const actions = el('div', 'today-chapter__actions');
  const go = el('a', 'ds-btn ds-btn--light ds-btn--small today-chapter__go');
  go.href = '#/student/learn';
  const chapters = button('▦ Chapters', 'ds-btn ds-btn--ghost ds-btn--small', () => { sfx('tap'); openChapterSheet(); });
  chapters.setAttribute('aria-haspopup', 'dialog');
  const subject = button('', 'ds-btn ds-btn--ghost ds-btn--small', () => { sfx('tap'); openSubjectSheet(); });
  subject.setAttribute('aria-haspopup', 'dialog');
  actions.append(go, chapters, subject);

  card.append(banner, actions);

  const sync = (state) => {
    const current = getSubject();
    const chapter = current.chapters[state.chapterIndex];
    const steps = state.journey[current.id][state.chapterIndex];
    const percent = Math.round(steps / JOURNEY_STEPS * 100);
    card.style.setProperty('--accent', chapter.color);
    emoji.textContent = chapter.emoji;
    eyebrow.textContent = `${current.emoji} ${current.name.toUpperCase()} · CHAPTER ${state.chapterIndex + 1} OF ${current.chapters.length}`;
    name.textContent = chapter.name;
    bar.firstChild.style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', String(percent));
    meta.textContent = steps >= JOURNEY_STEPS
      ? '🏆 Chapter mastered!'
      : `${steps} of ${JOURNEY_STEPS} steps · Next: ${journeySteps[steps].icon} ${journeySteps[steps].label}`;
    go.textContent = steps >= JOURNEY_STEPS ? 'REVIEW ›' : steps ? 'CONTINUE ›' : 'START ›';
    subject.textContent = `${current.emoji} Change subject`;
    prev.disabled = state.chapterIndex === 0;
    next.disabled = state.chapterIndex >= current.chapters.length - 1;
  };
  sync(getState());
  bindToNode(card, sync);
  return card;
}
