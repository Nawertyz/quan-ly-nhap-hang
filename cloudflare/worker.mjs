// Keep the QA database private until a verified session can supply the actor ID.
// This Worker serves the existing SPA and checks its binding only in scheduled QA runs.
export default {
  fetch(request, env) {
    return env.ASSETS.fetch(request)
  },

  async scheduled(_event, env) {
    const [tables, integrity] = await env.DB.batch([
      env.DB.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB '_*' AND name NOT GLOB 'sqlite_*'"),
      env.DB.prepare('PRAGMA foreign_key_check'),
    ])
    if (tables.results[0].n !== 16 || integrity.results.length) {
      throw new Error('Unexpected D1 schema or foreign key violation')
    }
  },
}
