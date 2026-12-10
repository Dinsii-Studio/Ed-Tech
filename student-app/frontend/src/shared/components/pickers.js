/** Subject and chapter picker sheets, opened from the header and the Learn trail. */
import { journeySubjects, journeySteps } from '../../features/learn/journey-data.js';
import {
  JOURNEY_STEPS,
  getState,
  getSubject,
  isChapterUnlocked,
  setChapter,
  setSubject,
  subjectPercent,
} from '../state/student-store.js';
import { button, el, openSheet, progressBar, sfx, toast } from './ui.js';

export function openSubjectSheet() {
  openSheet({
    title: 'Choose your subject 📚',
    render(body, close) {
      body.append(el('p', 'ds-muted', 'Switch any time. Each subject remembers your progress.'));
      const grid = el('div', 'ds-card-grid');
      for (const subject of journeySubjects) {
        const current = subject.id === getState().subjectId;
        const percent = subjectPercent(subject.id);
        const card = button('', `ds-pick-card${current ? ' is-current' : ''}`, () => {
          close();
          if (current) {
            toast(`You’re already in ${subject.name} 😊`);
            return;
          }
          setSubject(subject.id);
          sfx('right');
          toast(`${subject.emoji} ${subject.name} time!`);
        });
        card.style.setProperty('--accent', subject.color);
        card.append(
          el('span', 'ds-pick-card__badge', current ? 'You’re here' : `${percent}%`),
          el('span', 'ds-pick-card__emoji', subject.emoji),
          el('small', '', `${subject.chapters.length} chapters`),
          el('strong', '', subject.name),
          progressBar(percent, `${subject.name} progress`, 'ds-bar--light'),
        );
        if (current) card.setAttribute('aria-current', 'true');
        grid.append(card);
      }
      body.append(grid);
    },
  });
}

export function openChapterSheet() {
  const subject = getSubject();
  const filters = ['All', 'In progress', 'New', 'Done'];
  let filter = 'All';
  openSheet({
    title: `${subject.emoji} ${subject.name} chapters`,
    render(body, close) {
      const chips = el('div', 'ds-chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'Filter chapters');
      const grid = el('div', 'ds-card-grid');

      const draw = () => {
        chips.replaceChildren();
        for (const name of filters) {
          const chip = button(name, 'ds-chip', () => { filter = name; sfx('tap'); draw(); });
          chip.setAttribute('aria-pressed', String(name === filter));
          chips.append(chip);
        }
        grid.replaceChildren();
        const progress = getState().journey[subject.id];
        subject.chapters.forEach((chapter, index) => {
          const steps = progress[index];
          const status = steps >= JOURNEY_STEPS ? 'Done' : steps > 0 ? 'In progress' : 'New';
          if (filter !== 'All' && status !== filter) return;
          const unlocked = isChapterUnlocked(index);
          const card = button('', `ds-pick-card${unlocked ? '' : ' is-locked'}`, () => {
            if (!unlocked) {
              sfx('lock');
              toast(`🔒 Finish “${subject.chapters[index - 1].name}” first`);
              return;
            }
            setChapter(index);
            close();
            sfx('tap');
            if (window.location.hash !== '#/student/learn') window.location.hash = '#/student/learn';
          });
          card.style.setProperty('--accent', chapter.color);
          card.append(
            el('span', 'ds-pick-card__badge', index === getState().chapterIndex ? 'You’re here' : unlocked ? `${status === 'Done' ? 'Done ✓' : status}` : '🔒 Locked'),
            el('span', 'ds-pick-card__emoji', chapter.emoji),
            el('small', '', `Chapter ${index + 1} · ${steps}/${journeySteps.length} steps`),
            el('strong', '', chapter.name),
            progressBar(steps / JOURNEY_STEPS * 100, `${chapter.name} progress`, 'ds-bar--light'),
          );
          grid.append(card);
        });
        if (!grid.children.length) grid.append(el('p', 'ds-empty', 'No chapters match this filter yet.'));
      };
      draw();
      body.append(el('p', 'ds-muted', 'Jump to any unlocked chapter.'), chips, grid);
    },
  });
}
