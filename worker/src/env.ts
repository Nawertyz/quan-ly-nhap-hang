/** Bindings and variables available to the Worker (see wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Number of days a login session stays valid without activity. */
  SESSION_DAYS?: string;
  /** PBKDF2 iterations for new password hashes (bounded by the Free plan CPU budget). */
  PASSWORD_ITERATIONS?: string;
  /** "1" to accept legacy bcrypt hashes migrated from Supabase Auth (rehashed after first login). */
  ALLOW_LEGACY_BCRYPT?: string;
}

/** The authenticated user attached to a request by the session middleware. */
export interface SessionUser {
  id: string;
  email: string;
}

export type Role = 'owner' | 'staff' | 'viewer';

export interface AppVariables {
  user: SessionUser;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
