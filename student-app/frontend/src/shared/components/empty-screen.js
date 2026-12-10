export function renderEmptyScreen({ title, description }) {
  const section = document.createElement('section');
  section.className = 'empty-screen';
  section.setAttribute('aria-labelledby', 'screen-title');

  const heading = document.createElement('h1');
  heading.id = 'screen-title';
  heading.textContent = title;

  const message = document.createElement('p');
  message.textContent = description;

  const status = document.createElement('p');
  status.className = 'empty-screen__status';
  status.textContent = 'No live data or product behavior is enabled.';

  section.append(heading, message, status);
  return section;
}
