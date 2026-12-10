/**
 * Daily brain teaser (prototype "10-second brain teaser"). Wrong answers can
 * be retried; the first correct answer of the day pays TEASER_REWARD.
 */
import { brainTeasers, pickBrainTeaser, TEASER_REWARD } from './today-data.js';
import { addRewards, bindToNode, claimTeaserReward, getState } from '../../shared/state/student-store.js';
import { button, celebrate, el, sfx } from '../../shared/components/ui.js';

/** Which teaser is on screen and whether it is solved (kept across page visits). */
const teaserView = { id: null, solved: false, startedAt: 0 };

export function renderTodayTeaser() {
  const card = el('section', 'today-sec today-teaser');
  card.setAttribute('aria-labelledby', 'today-teaser-title');

  const draw = () => {
    if (!teaserView.id) {
      teaserView.id = pickBrainTeaser().id;
      teaserView.startedAt = performance.now();
    }
    const teaser = pickById(teaserView.id);

    const head = el('div', 'today-sec__head');
    const heading = el('h2', 'today-sec__title');
    heading.id = 'today-teaser-title';
    heading.append(el('span', 'today-sec__icon', '⚡'), el('span', '', 'Brain teaser'));
    head.append(heading, el('span', 'today-sec__tag', getState().teaserRewarded ? 'REWARD COLLECTED' : `+${TEASER_REWARD.xp} XP · 💎 ${TEASER_REWARD.diamonds}`));

    const answers = el('div', 'today-teaser__answers');
    answers.setAttribute('role', 'group');
    answers.setAttribute('aria-label', 'Choose an answer');
    const feedback = el('p', 'today-teaser__feedback');
    feedback.setAttribute('aria-live', 'polite');

    for (const answer of teaser.answers) {
      const choice = button(answer, 'ds-option', () => {
        if (teaserView.solved) return;
        if (answer !== teaser.correctAnswer) {
          choice.classList.add('is-wrong');
          choice.disabled = true;
          feedback.className = 'today-teaser__feedback is-wrong';
          feedback.textContent = 'Almost! Try another answer 💪';
          sfx('wrong');
          return;
        }
        teaserView.solved = true;
        const seconds = ((performance.now() - teaserView.startedAt) / 1000).toFixed(1);
        choice.classList.add('is-correct');
        answers.querySelectorAll('button').forEach((node) => { node.disabled = true; });
        feedback.className = 'today-teaser__feedback is-correct';
        sfx('right');
        if (!claimTeaserReward()) {
          feedback.textContent = `Correct in ${seconds}s! ${teaser.explanation} Today’s reward is already collected.`;
          return;
        }
        feedback.textContent = `Brilliant, solved in ${seconds}s! ${teaser.explanation}`;
        celebrate(choice, TEASER_REWARD, addRewards({ ...TEASER_REWARD, reason: 'teaser' }));
      });
      if (teaserView.solved) {
        choice.disabled = true;
        if (answer === teaser.correctAnswer) choice.classList.add('is-correct');
      }
      answers.append(choice);
    }
    if (teaserView.solved) {
      feedback.className = 'today-teaser__feedback is-correct';
      feedback.textContent = `Solved! ${teaser.explanation}`;
    }

    const another = button('↻ Another teaser', 'ds-link-btn today-teaser__next', () => {
      teaserView.id = pickBrainTeaser(teaserView.id).id;
      teaserView.solved = false;
      teaserView.startedAt = performance.now();
      sfx('tap');
      draw();
    });
    card.replaceChildren(head, el('p', 'today-teaser__question', teaser.prompt), answers, feedback, another);
  };
  draw();
  bindToNode(card, (_, change) => { if (change.type === 'reset') { teaserView.solved = false; draw(); } });
  return card;
}

function pickById(id) {
  return brainTeasers.find((teaser) => teaser.id === id) ?? brainTeasers[0];
}
