import { parentPages } from '../../app/routes.js';
import { renderApplicationLayout } from './application-layout.js';
import { mockSession } from '../../services/auth/mock-session.js';

export function renderParentLayout(activePage, content) {
  const shell = renderApplicationLayout('Parent app', activePage, parentPages, content);
  shell.classList.add('app-shell--parent');
  const logout = document.createElement('a');
  logout.className = 'app-header__logout';
  logout.href = './src/features/auth/login-ui.html#role';
  logout.textContent = 'Log out';
  logout.addEventListener('click', () => mockSession.clear());
  shell.querySelector('.app-header').append(logout);
  return shell;
}
