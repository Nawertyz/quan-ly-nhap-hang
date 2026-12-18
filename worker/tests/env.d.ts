/** Bindings visible to tests through `env` from cloudflare:workers. */
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    ASSETS: Fetcher;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    SESSION_DAYS?: string;
    PASSWORD_ITERATIONS?: string;
    ALLOW_LEGACY_BCRYPT?: string;
  }
  interface GlobalProps {
    mainModule: typeof import('../src/index');
  }
}
