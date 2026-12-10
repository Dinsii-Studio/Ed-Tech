/**
 * A short multiple-choice activity shown in a bottom sheet.
 * Wrong answers can be retried; the result counts first-try correct answers.
 * Used by the Today mission, the Learn trail and Cognitive games (mock content).
 */
import { button, el, openSheet, progressBar, sfx, shuffle } from './ui.js';

export function runQuickQuiz({ title, eyebrow, questions, rewardText, onComplete }) {
  let index = 0;
  let firstTry = 0;
  let finished = false;

  openSheet({
    title,
    className: 'ds-quiz-sheet',
    onClose: () => {
      if (!finished) onComplete?.(null);
    },
    render(body, close) {
      const renderQuestion = () => {
        const question = questions[index];
        let missed = false;
        const card = el('div', 'ds-quiz');
        const meta = el('p', 'ds-eyebrow', `${eyebrow ?? 'QUICK CHECK'} · ${index + 1} of ${questions.length}`);
        const prompt = el('h3', 'ds-quiz__prompt', question.prompt);
        const options = el('div', 'ds-quiz__options');
        options.setAttribute('role', 'group');
        options.setAttribute('aria-label', 'Answer choices');
        const feedback = el('p', 'ds-quiz__feedback', 'Pick the right answer!');
        feedback.setAttribute('aria-live', 'polite');

        for (const option of shuffle(question.options)) {
          const choice = button(option, 'ds-option', () => {
            if (option === question.answer) {
              if (!missed) firstTry += 1;
              choice.classList.add('is-correct');
              options.querySelectorAll('button').forEach((node) => { node.disabled = true; });
              feedback.textContent = 'Correct! 🎉';
              feedback.className = 'ds-quiz__feedback is-correct';
              sfx('right');
              setTimeout(() => {
                index += 1;
                if (index < questions.length) renderQuestion();
                else renderResult();
              }, 750);
              return;
            }
            missed = true;
            choice.classList.add('is-wrong');
            choice.disabled = true;
            feedback.textContent = 'Not quite. Try again, you’ve got this! 💪';
            feedback.className = 'ds-quiz__feedback is-wrong';
            sfx('wrong');
          });
          options.append(choice);
        }
        card.append(
          progressBar(index / questions.length * 100, 'Activity progress', 'ds-bar--thin'),
          meta,
          prompt,
          options,
          feedback,
        );
        body.replaceChildren(card);
        options.querySelector('button')?.focus({ preventScroll: true });
      };

      const renderResult = () => {
        finished = true;
        const stars = firstTry === questions.length ? 3 : firstTry >= questions.length / 2 ? 2 : 1;
        const result = el('div', 'ds-quiz ds-quiz--result');
        result.append(
          el('span', 'ds-quiz__trophy', stars === 3 ? '🏆' : stars === 2 ? '🎉' : '👏'),
          el('h3', 'ds-quiz__prompt', stars === 3 ? 'Perfect run!' : stars === 2 ? 'Great job!' : 'Nice effort!'),
          el('p', 'ds-quiz__stars', '⭐'.repeat(stars) + '☆'.repeat(3 - stars)),
          el('p', 'ds-muted', `${firstTry} of ${questions.length} right on the first try.`),
        );
        if (rewardText) result.append(el('p', 'ds-quiz__reward', rewardText));
        const collect = button('COLLECT', 'ds-btn ds-btn--gold', () => {
          onComplete?.({ correct: firstTry, total: questions.length, stars, anchor: collect });
          close();
        });
        collect.setAttribute('autofocus', '');
        result.append(collect);
        body.replaceChildren(result);
        collect.focus({ preventScroll: true });
        sfx('level');
      };

      renderQuestion();
    },
  });
}
