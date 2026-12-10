import { resolveRoute } from './routes.js';

/**
 * @param {object} options
 * @param {(path: string) => string | null} [options.guard] returns a URL to
 *   redirect to (relative to index.html), or null to render the route.
 */
export function createRouter({ root, routes, guard = () => null }) {
  if (!(root instanceof Element)) {
    throw new TypeError('Router root must be a DOM element.');
  }

  const render = () => {
    const path = window.location.hash.slice(1) || '/';
    const redirect = guard(path);
    if (redirect) {
      if (redirect.startsWith('#')) window.location.replace(redirect);
      else window.location.replace(new URL(redirect, window.location.href));
      return;
    }
    const route = resolveRoute(path, routes);
    document.title = route.audience
      ? `Dinsii | ${route.audience === 'student' ? 'Student' : 'Parent'} app`
      : 'Dinsii | Student and Parent App';
    root.replaceChildren(route.render());
  };

  window.addEventListener('hashchange', render);
  render();

  return () => window.removeEventListener('hashchange', render);
}
