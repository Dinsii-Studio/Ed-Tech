import { createRouter } from './app/router.js';
import { appRoutes } from './app/routes.js';
import { guardAppRoute, mockSession } from './services/auth/mock-session.js';

const root = document.querySelector('#app');

if (!root) {
  throw new Error('Missing #app application root.');
}

createRouter({
  root,
  routes: appRoutes,
  // Mock-only role isolation: students see student routes, parents see parent routes.
  guard: (path) => guardAppRoute(path, mockSession.get()),
});
