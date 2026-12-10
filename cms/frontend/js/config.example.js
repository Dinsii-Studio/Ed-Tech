/* Copy to js/config.js (git-ignored) and edit. Without js/config.js the CMS runs in demo mode.
 *
 * Only public values belong here: this file is served to every browser.
 *   apiBaseUrl       FastAPI origin, e.g. http://localhost:8000 (the /api/v1 prefix is added).
 *   supabaseUrl      https://<project-ref>.supabase.co
 *   supabaseAnonKey  the project's anon / publishable key (public by design).
 * NEVER put a service-role key, a database URL or any password here.
 *
 * The backend must list this site's origin in DINSII_CORS_ORIGINS.
 */
window.DINSII_CONFIG = {
  mode: 'demo', // 'demo' (built-in sample data) | 'mock' (in-memory API) | 'live' (FastAPI)
  apiBaseUrl: '',
  supabaseUrl: '',
  supabaseAnonKey: '',
};
