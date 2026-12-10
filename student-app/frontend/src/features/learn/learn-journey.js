/**
 * Gamified chapter trail for the Learn page, adapted from the prototype.
 * Mock content and mock rewards only; completion lives in the student store.
 */
import { chapterSteps, journeySteps } from './journey-data.js';
import {
  JOURNEY_STEPS,
  addRewards,
  bindToNode,
  completeJourneyStep,
  getState,
  getSubject,
  isChapterUnlocked,
  setChapter,
} from '../../shared/state/student-store.js';
import { openChapterSheet, openSubjectSheet } from '../../shared/components/pickers.js';
import { runQuickQuiz } from '../../shared/components/quick-quiz.js';
import {
  button,
  celebrate,
  confetti,
  el,
  openSheet,
  prefersReducedMotion,
  progressBar,
  sfx,
  toast,
} from '../../shared/components/ui.js';

const TRAIL_X = [24, 70, 34, 74, 50];

function finishStep(step, chapterIndex, anchor) {
  const steps = completeJourneyStep(chapterIndex, step.index);
  const rewards = { xp: step.xp, diamonds: step.diamonds };
  celebrate(anchor, rewards, addRewards({ ...rewards, reason: `journey-${step.id}` }));
  if (steps >= JOURNEY_STEPS) {
    const subject = getSubject();
    confetti(innerWidth / 2, innerHeight * 0.35, 100);
    toast(`🏆 ${subject.chapters[chapterIndex].name} mastered!`);
    if (chapterIndex + 1 < subject.chapters.length) {
      setTimeout(() => {
        setChapter(chapterIndex + 1);
        toast(`🔓 ${subject.chapters[chapterIndex + 1].name} unlocked!`);
      }, 1200);
    }
  }
}

function openVideoStep(step, chapter, chapterIndex) {
  openSheet({
    title: `🎬 ${chapter.name}: video`,
    render(body, close) {
      const screen = el('div', 'journey-video');
      screen.style.setProperty('--accent', chapter.color);
      const caption = el('p', 'journey-video__caption', chapter.tip);
      const bar = progressBar(0, 'Video progress', 'ds-bar--gold');
      const status = el('p', 'ds-muted', 'Demo video: no real video is streamed yet.');
      status.setAttribute('aria-live', 'polite');
      screen.append(el('span', 'journey-video__emoji', chapter.emoji), caption);
      const done = button('MARK WATCHED', 'ds-btn ds-btn--gold', () => {
        finishStep(step, chapterIndex, done);
        close();
      });
      done.disabled = true;
      const play = button('▶ PLAY', 'ds-btn', () => {
        play.disabled = true;
        sfx('open');
        const duration = prefersReducedMotion() ? 200 : 2600;
        const started = performance.now();
        const tick = (now) => {
          const percent = Math.min(100, (now - started) / duration * 100);
          bar.firstChild.style.width = `${percent}%`;
          bar.setAttribute('aria-valuenow', String(Math.round(percent)));
          if (percent < 100 && screen.isConnected) requestAnimationFrame(tick);
          else {
            status.textContent = 'Finished! Collect your reward.';
            done.disabled = false;
            done.focus({ preventScroll: true });
          }
        };
        requestAnimationFrame(tick);
      });
      play.setAttribute('autofocus', '');
      const controls = el('div', 'ds-row');
      controls.append(play, done);
      body.append(screen, bar, status, controls);
    },
  });
}

function openChestStep(step, chapter, chapterIndex) {
  openSheet({
    title: '🎁 Treasure chest',
    className: 'chest-sheet',
    render(body, close) {
      let taps = 0;
      const chest = button('🎁', 'journey-chest', () => {
        if (taps >= 3) return;
        taps += 1;
        dots.children[taps - 1].classList.add('is-on');
        chest.classList.remove('is-hit');
        void chest.offsetWidth;
        chest.classList.add('is-hit');
        sfx('coin');
        if (taps < 3) {
          hint.textContent = taps === 1 ? 'Keep tapping!' : 'One more tap!';
          return;
        }
        chest.textContent = '🎉';
        hint.textContent = `You found +${step.xp} XP and 💎 ${step.diamonds}!`;
        confetti(innerWidth / 2, innerHeight * 0.45, 80);
        const collect = button('COLLECT', 'ds-btn ds-btn--gold', () => {
          finishStep(step, chapterIndex, collect);
          close();
        });
        body.append(collect);
        collect.focus({ preventScroll: true });
      });
      chest.setAttribute('aria-label', 'Tap the chest three times to open it');
      chest.setAttribute('autofocus', '');
      const dots = el('div', 'journey-chest__dots');
      for (let index = 0; index < 3; index += 1) dots.append(el('i'));
      const hint = el('p', 'journey-chest__hint', 'Tap the chest 3 times to open it');
      hint.setAttribute('aria-live', 'polite');
      body.append(el('p', 'ds-muted', `${chapter.emoji} ${chapter.name}`), chest, dots, hint);
    },
  });
}

function startStep(step, chapter, chapterIndex) {
  if (step.id === 'video') return openVideoStep(step, chapter, chapterIndex);
  if (step.id === 'chest') return openChestStep(step, chapter, chapterIndex);
  const questions = step.id === 'lesson' ? chapter.questions.slice(0, 1) : chapter.questions;
  if (step.id === 'lesson') {
    return openSheet({
      title: `📖 ${chapter.name}`,
      render(body, close) {
        const idea = el('div', 'journey-idea');
        idea.style.setProperty('--accent', chapter.color);
        idea.append(el('span', '', chapter.emoji), el('p', 'ds-eyebrow', 'THE BIG IDEA'), el('h3', '', chapter.tip));
        const next = button('GOT IT → CHECK', 'ds-btn ds-btn--gold', () => {
          close();
          runQuiz();
        });
        next.setAttribute('autofocus', '');
        body.append(idea, el('p', 'ds-muted', 'Sample content · pending academic review.'), next);
      },
    });
  }
  return runQuiz();

  function runQuiz() {
    runQuickQuiz({
      title: `${step.icon} ${chapter.name}: ${step.label}`,
      eyebrow: step.label.toUpperCase(),
      questions,
      rewardText: `+${step.xp} XP · 💎 ${step.diamonds}`,
      onComplete(result) {
        if (result) finishStep(step, chapterIndex, result.anchor);
      },
    });
  }
}

function openStepPopover(step, chapter, chapterIndex) {
  if (step.status === 'locked') {
    sfx('lock');
    toast(`🔒 Finish “${journeySteps[step.index - 1].label}” first to unlock ${step.label}`);
    return;
  }
  if (step.status === 'done') {
    sfx('tap');
    toast(`✅ ${step.label} done. Great revision! 🌟`);
    return;
  }
  openSheet({
    title: `${step.icon} ${step.label}`,
    render(body, close) {
      body.append(
        el('p', 'ds-muted', `${chapter.name} · Step ${step.index + 1} of ${JOURNEY_STEPS} · ⏱ ${step.minutes} min`),
        el('p', '', step.blurb),
      );
      const start = button(`START +${step.xp} XP`, 'ds-btn ds-btn--gold', () => {
        close();
        sfx('right');
        setTimeout(() => startStep(step, chapter, chapterIndex), 120);
      });
      start.setAttribute('autofocus', '');
      body.append(start);
    },
  });
}

export function renderLearnJourney() {
  const section = el('section', 'journey');
  section.setAttribute('aria-labelledby', 'journey-title');

  const sync = () => {
    const state = getState();
    const subject = getSubject();
    const chapterIndex = state.chapterIndex;
    const chapter = subject.chapters[chapterIndex];
    const completed = state.journey[subject.id][chapterIndex];
    section.style.setProperty('--accent', chapter.color);

    const banner = el('div', 'journey-banner');
    const prev = button('‹', 'journey-banner__arrow', () => { setChapter(chapterIndex - 1); sfx('tap'); });
    prev.setAttribute('aria-label', 'Previous chapter');
    prev.disabled = chapterIndex === 0;
    const next = button('›', 'journey-banner__arrow', () => {
      if (!isChapterUnlocked(chapterIndex + 1)) {
        sfx('lock');
        toast(`🔒 Finish “${chapter.name}” to unlock the next chapter`);
        return;
      }
      setChapter(chapterIndex + 1);
      sfx('tap');
    });
    next.setAttribute('aria-label', 'Next chapter');
    next.disabled = chapterIndex === subject.chapters.length - 1;
    const info = el('div', 'journey-banner__info');
    const title = el('h1', '', chapter.name);
    title.id = 'journey-title';
    info.append(
      el('small', 'ds-eyebrow', `${subject.emoji} ${subject.name.toUpperCase()} · CHAPTER ${chapterIndex + 1}/${subject.chapters.length}`),
      title,
      progressBar(completed / JOURNEY_STEPS * 100, 'Chapter progress', 'ds-bar--light'),
    );
    banner.append(prev, el('span', 'journey-banner__emoji', chapter.emoji), info, next);

    const tools = el('div', 'journey-tools');
    tools.append(
      button('▦ All chapters', 'ds-chip', () => openChapterSheet()),
      button(`${subject.emoji} Change subject`, 'ds-chip', () => openSubjectSheet()),
    );

    const trail = el('ol', 'journey-trail');
    trail.setAttribute('aria-label', `${chapter.name} learning steps`);
    const steps = chapterSteps(completed);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    path.setAttribute('class', 'journey-trail__path');
    path.setAttribute('viewBox', '0 0 100 500');
    path.setAttribute('preserveAspectRatio', 'none');
    path.setAttribute('aria-hidden', 'true');
    const points = TRAIL_X.map((x, index) => [x, 50 + index * 100]);
    const d = points.reduce((acc, [x, y], index) => {
      if (!index) return `M${x} ${y}`;
      const [px, py] = points[index - 1];
      return `${acc} C${px} ${py + 50} ${x} ${y - 50} ${x} ${y}`;
    }, '');
    path.innerHTML = `<path d="${d}" class="journey-trail__bg"/><path d="${d}" class="journey-trail__fill" pathLength="100" style="stroke-dasharray:${Math.min(100, completed / (JOURNEY_STEPS - 1) * 100)} 100"/>`;
    trail.append(path);

    for (const step of steps) {
      const item = el('li', `journey-node is-${step.status}${step.id === 'chest' ? ' is-chest' : ''}`);
      item.style.setProperty('--x', `${TRAIL_X[step.index]}%`);
      item.style.setProperty('--i', String(step.index));
      const node = button('', 'journey-node__disc', () => openStepPopover(step, chapter, chapterIndex));
      node.setAttribute('aria-label', `${step.label}, ${step.status === 'done' ? 'completed' : step.status === 'current' ? 'start here' : 'locked'}`);
      node.append(el('span', '', step.status === 'locked' ? '🔒' : step.icon));
      if (step.status === 'done') node.append(el('i', 'journey-node__tick', '✓'));
      if (step.status === 'current') item.append(el('span', 'journey-node__start', 'START'));
      item.append(node, el('span', 'journey-node__label', step.label));
      if (step.status === 'done' && step.index < 3) item.append(el('span', 'journey-node__stars', '⭐⭐⭐'));
      trail.append(item);
    }

    const tip = el('div', 'journey-tip');
    tip.append(el('span', '', '🦉'), el('p', '', chapter.tip));

    section.replaceChildren(banner, tools, trail, tip);
  };
  sync();
  bindToNode(section, (state, change) => {
    if (['subject', 'chapter', 'journey', 'reset'].includes(change.type)) sync();
  });
  return section;
}
