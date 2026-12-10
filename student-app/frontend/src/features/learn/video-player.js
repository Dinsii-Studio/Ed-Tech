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

function formatTime(seconds) {
  const wholeSeconds = Math.floor(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`;
}

export function renderVideoPlayer({ lesson, initialProgress, api, onActivityUpdate }) {
  const section = createElement('section', 'learn-player');
  section.setAttribute('aria-label', `Video lesson: ${lesson.title}`);
  const duration = lesson.durationSeconds;
  let position = initialProgress?.positionSeconds ?? 0;
  let playing = false;
  let interval = null;
  let pendingSave = null;
  let currentProgress = initialProgress ?? {
    positionSeconds: 0,
    progressPercent: 0,
    completed: false,
  };

  const title = createElement('h3', '', lesson.title);
  const notice = createElement(
    'p',
    'learn-player__notice',
    'Mock playback simulation; this sample reference has no video file.',
  );
  const reference = createElement('code', 'learn-player__reference', lesson.reference);
  const time = createElement('span', 'learn-player__time');
  const progressBar = createElement('progress', 'learn-player__progress');
  progressBar.max = 100;
  progressBar.setAttribute('aria-label', 'Video lesson progress');
  const progressLabel = createElement('span', 'learn-player__status');
  const error = createElement('p', 'learn-player__error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const controls = createElement('div', 'learn-player__controls');
  const toggleButton = createElement('button', 'learn-player__button', 'Play');
  toggleButton.type = 'button';
  const scrubberLabel = createElement('label', 'learn-player__scrubber-label', 'Lesson position');
  const scrubber = createElement('input', 'learn-player__scrubber');
  scrubber.type = 'range';
  scrubber.min = '0';
  scrubber.max = String(duration);
  scrubber.step = '1';
  scrubber.setAttribute('aria-label', 'Lesson position');
  scrubberLabel.append(scrubber);
  const completeButton = createElement('button', 'learn-player__button', 'Mark lesson complete');
  completeButton.type = 'button';
  completeButton.disabled = true;

  function update() {
    time.textContent = `${formatTime(position)} / ${formatTime(duration)}`;
    scrubber.value = String(position);
    progressBar.value = currentProgress.progressPercent ?? 0;
    progressLabel.textContent = currentProgress.completed
      ? 'Lesson completed'
      : `${currentProgress.progressPercent ?? 0}% progress saved`;
    completeButton.disabled = currentProgress.completed || (position / duration) < 0.9;
    toggleButton.textContent = playing ? 'Pause' : 'Play';
  }

  async function saveProgress(event = 'progress', savePosition = position) {
    pendingSave = { event, positionSeconds: savePosition };
    error.hidden = true;
    try {
      currentProgress = await api.recordVideoProgress({
        conceptId: lesson.conceptId,
        positionSeconds: savePosition,
        event,
      });
      pendingSave = null;
      update();
      onActivityUpdate();
    } catch (saveError) {
      error.replaceChildren(
        document.createTextNode(`${saveError.message} `),
      );
      const retry = createElement('button', 'learn-player__retry', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', () => {
        if (pendingSave) {
          saveProgress(pendingSave.event, pendingSave.positionSeconds);
        }
      });
      error.append(retry);
      error.hidden = false;
    }
  }

  function stopPlayback() {
    playing = false;
    if (interval !== null) {
      clearInterval(interval);
      interval = null;
    }
    update();
  }

  toggleButton.addEventListener('click', () => {
    if (playing) {
      stopPlayback();
      saveProgress();
      return;
    }
    if (position >= duration) {
      position = 0;
    }
    playing = true;
    update();
    interval = setInterval(() => {
      if (!section.isConnected) {
        stopPlayback();
        return;
      }
      position = Math.min(duration, position + 1);
      update();
      if (position >= duration) {
        stopPlayback();
        saveProgress();
      } else if (position % 10 === 0) {
        saveProgress();
      }
    }, 1000);
  });

  scrubber.addEventListener('input', () => {
    position = Number(scrubber.value);
    update();
  });
  scrubber.addEventListener('change', () => saveProgress());
  completeButton.addEventListener('click', () => {
    position = duration;
    saveProgress('completed', duration);
  });

  controls.append(toggleButton, scrubberLabel, time, completeButton);
  section.append(
    createElement('span', 'learn-card__badge', 'Sample · pending academic review'),
    title,
    notice,
    reference,
    progressBar,
    progressLabel,
    controls,
    error,
  );
  update();
  return section;
}
