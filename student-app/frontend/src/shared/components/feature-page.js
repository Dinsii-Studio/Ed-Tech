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

function renderLoadingState(title) {
  const state = createElement('p', 'feature-state feature-state--loading', `Loading ${title}…`);
  state.setAttribute('role', 'status');
  return state;
}

function renderEmptyState(message, action) {
  const state = createElement('section', 'feature-state feature-state--empty');
  state.setAttribute('role', 'status');
  state.append(
    createElement('h2', '', 'Nothing here yet'),
    createElement('p', '', message),
  );
  if (action) {
    const link = createElement('a', 'feature-state__action', action.label);
    link.href = action.href;
    state.append(link);
  }
  return state;
}

function renderErrorState(message, retry) {
  const state = createElement('section', 'feature-state feature-state--error');
  state.setAttribute('role', 'alert');
  state.append(
    createElement('h2', '', 'This page could not be loaded'),
    createElement('p', '', message),
  );
  const button = createElement('button', 'feature-state__action', 'Try again');
  button.type = 'button';
  button.addEventListener('click', retry);
  state.append(button);
  return state;
}

export function renderFeaturePage({
  title,
  description,
  emptyMessage,
  action,
  load = async () => [],
}) {
  const page = createElement('section', 'feature-page');
  const heading = createElement('h1', '', title);
  heading.id = `feature-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-title`;
  page.setAttribute('aria-labelledby', heading.id);
  page.append(
    heading,
    createElement('p', 'feature-page__description', description),
  );

  const content = createElement('div', 'feature-page__content');
  content.setAttribute('aria-live', 'polite');
  page.append(content);

  async function loadPage() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(renderLoadingState(title));
    try {
      const result = await load();
      if (result !== null && (!Array.isArray(result) || result.length > 0)) {
        throw new TypeError('This Phase 1 shell does not render product data yet.');
      }
      content.replaceChildren(renderEmptyState(emptyMessage, action));
    } catch (error) {
      content.replaceChildren(renderErrorState(
        error instanceof Error ? error.message : 'The request could not be completed.',
        loadPage,
      ));
    } finally {
      content.removeAttribute('aria-busy');
    }
  }

  void loadPage();
  return page;
}
