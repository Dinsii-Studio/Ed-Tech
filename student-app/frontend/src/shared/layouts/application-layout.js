export function renderApplicationLayout(title, activePage, pages, content) {
  const shell = document.createElement('div');
  shell.className = 'app-shell';

  const header = document.createElement('header');
  header.className = 'app-header';

  const brand = document.createElement('a');
  brand.className = 'app-header__brand';
  brand.href = './src/features/auth/login-ui.html#role';
  brand.textContent = 'Dinsii';

  const audience = document.createElement('span');
  audience.className = 'app-header__audience';
  audience.textContent = title;

  const notice = document.createElement('span');
  notice.className = 'connection-status';
  notice.textContent = 'Mock mode · database not connected';

  header.append(brand, audience, notice);

  const nav = document.createElement('nav');
  nav.className = 'app-nav';
  nav.setAttribute('aria-label', `${title} navigation`);

  for (const page of pages) {
    const link = document.createElement('a');
    link.href = `#${page.path}`;
    link.textContent = page.label;
    if (page.path === activePage.path) {
      link.setAttribute('aria-current', 'page');
    }
    nav.append(link);
  }

  const main = document.createElement('main');
  main.className = 'app-main';
  main.append(content);

  shell.append(header, nav, main);
  return shell;
}
