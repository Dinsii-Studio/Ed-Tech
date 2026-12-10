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

function showError(container, error, retry) {
  container.replaceChildren();
  const panel = createElement('div', 'learn-quiz__error');
  panel.setAttribute('role', 'alert');
  const button = createElement('button', 'learn-quiz__button', 'Try again');
  button.type = 'button';
  button.addEventListener('click', retry);
  panel.append(createElement('p', '', error.message), button);
  container.append(panel);
}

export function renderQuizPanel({
  conceptId,
  api,
  onMastery = () => {},
  onActivityUpdate = () => {},
}) {
  const section = createElement('section', 'learn-lesson__section learn-quiz');
  section.append(
    createElement('h3', '', 'Practice run'),
    createElement('p', 'learn-quiz__notice', 'Sample questions · pending academic review'),
  );
  const content = createElement('div', 'learn-quiz__content');
  content.setAttribute('aria-live', 'polite');
  content.append(createElement('p', 'learn-loading', 'Loading quiz options…'));
  section.append(content);

  async function loadOptions() {
    content.replaceChildren(createElement('p', 'learn-loading', 'Loading quiz options…'));
    try {
      const options = await api.getQuizOptions(conceptId);
      if (options.length === 0) {
        content.replaceChildren(createElement('p', 'learn-empty', 'No quizzes are available for this concept yet.'));
        return;
      }
      const choices = createElement('div', 'learn-quiz__choices');
      choices.setAttribute('aria-label', 'Choose quiz difficulty');
      for (const option of options) {
        const label = `${option.difficulty[0].toUpperCase()}${option.difficulty.slice(1)}`;
        const button = createElement(
          'button',
          'learn-quiz__button',
          `${label} · ${option.questionCount} questions`,
        );
        button.type = 'button';
        button.addEventListener('click', () => startQuiz(option.difficulty));
        choices.append(button);
      }
      content.replaceChildren(choices);
    } catch (error) {
      showError(content, error, loadOptions);
    }
  }

  async function startQuiz(difficulty) {
    content.replaceChildren(createElement('p', 'learn-loading', 'Preparing quiz…'));
    try {
      const quiz = await api.startQuiz({ conceptId, difficulty });
      renderQuestion(quiz, 0, new Map());
    } catch (error) {
      showError(content, error, () => startQuiz(difficulty));
    }
  }

  function renderQuestion(quiz, questionIndex, answers) {
    const question = quiz.questions[questionIndex];
    const card = createElement('div', 'learn-quiz__question');
    const progressLabel = createElement(
      'p',
      'learn-quiz__progress-label',
      `Quick check · ${quiz.difficulty} · Question ${questionIndex + 1} of ${quiz.questionCount}`,
    );
    const progress = createElement('progress', 'learn-quiz__progress');
    progress.max = quiz.questionCount;
    progress.value = questionIndex + 1;
    progress.setAttribute('aria-label', 'Quiz question progress');
    const prompt = createElement('h4', 'learn-quiz__prompt', question.prompt);
    const form = createElement('form', 'learn-quiz__form');
    const inputId = `learn-answer-${question.id}`;
    const label = createElement('label', '', 'Your answer');
    label.htmlFor = inputId;
    const input = createElement('input', 'learn-quiz__answer');
    input.id = inputId;
    input.type = 'text';
    input.name = question.id;
    input.maxLength = 500;
    input.autocomplete = 'off';
    input.required = true;
    const feedback = createElement('p', 'learn-quiz__feedback');
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    const check = createElement('button', 'learn-quiz__button', 'Check answer');
    check.type = 'submit';
    form.append(label, input, feedback, check);
    card.append(progressLabel, progress, prompt, form);
    content.replaceChildren(card);
    input.focus();

    let isCorrect = false;
    let isSubmitting = false;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (isSubmitting) {
        return;
      }
      if (isCorrect) {
        if (questionIndex + 1 < quiz.questionCount) {
          renderQuestion(quiz, questionIndex + 1, answers);
        } else {
          isSubmitting = true;
          await submitQuiz(quiz, answers, check, feedback);
          isSubmitting = false;
        }
        return;
      }

      isSubmitting = true;
      check.disabled = true;
      feedback.className = 'learn-quiz__feedback';
      feedback.textContent = 'Checking your answer…';
      try {
        const result = await api.checkQuizAnswer(quiz.attemptId, {
          questionId: question.id,
          answer: input.value,
        });
        if (result.correct) {
          isCorrect = true;
          answers.set(question.id, input.value);
          input.disabled = true;
          feedback.classList.add('learn-quiz__feedback--correct');
          feedback.textContent = 'Correct! Great work.';
          check.textContent = questionIndex + 1 < quiz.questionCount
            ? 'Next question'
            : 'Finish quiz';
          check.disabled = false;
        } else {
          feedback.classList.add('learn-quiz__feedback--incorrect');
          feedback.textContent = 'Not quite. Try another answer.';
          check.disabled = false;
          input.focus();
        }
      } catch (error) {
        feedback.classList.add('learn-quiz__feedback--error');
        feedback.textContent = error.message;
        check.disabled = false;
        input.focus();
      } finally {
        isSubmitting = false;
      }
    });
  }

  async function submitQuiz(quiz, answers, submitButton, feedback) {
    submitButton.disabled = true;
    feedback.className = 'learn-quiz__feedback';
    feedback.textContent = 'Submitting your quiz…';
    try {
      const result = await api.submitQuiz(quiz.attemptId, quiz.questions.map((question) => ({
        questionId: question.id,
        answer: answers.get(question.id) ?? '',
      })));
      renderResult(result);
      onMastery(result.mastery);
      onActivityUpdate();
    } catch (error) {
      feedback.classList.add('learn-quiz__feedback--error');
      feedback.textContent = error.message;
      submitButton.disabled = false;
    }
  }

  function renderResult(result) {
    const review = createElement('ol', 'learn-quiz__review');
    for (const answer of result.results) {
      const question = createElement('li', 'learn-quiz__review-item');
      question.append(
        createElement('p', 'learn-quiz__review-prompt', answer.prompt),
        createElement('p', '', `${answer.correct ? 'Correct' : 'Not quite'} · Your answer: ${answer.answer || 'No answer'}`),
        createElement('p', '', `Answer: ${answer.correctAnswer}`),
      );
      review.append(question);
    }
    const resultPanel = createElement('div', 'learn-quiz__result');
    resultPanel.append(
      createElement('h4', '', `Score: ${result.scorePercent}%`),
      createElement('p', '', `${result.correctCount} of ${result.questionCount} correct`),
      createElement('p', '', `Concept mastery: ${result.mastery.masteryPercent}% (${result.mastery.level})`),
      createElement('h5', '', 'Answer review'),
      review,
    );
    const retry = createElement('button', 'learn-quiz__button', 'Choose another quiz');
    retry.type = 'button';
    retry.addEventListener('click', loadOptions);
    resultPanel.append(retry);
    content.replaceChildren(resultPanel);
  }

  loadOptions();
  return section;
}
