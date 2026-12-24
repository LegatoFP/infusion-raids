// Minimal D1 shim over node:sqlite for local tests and the dev server. Not used in production.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function makeD1(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => {
    const stmt = db.prepare(sql);
    return {
      bind(...args) { const b = args; return {
        async first() { const r = stmt.get(...b); return r ? { ...r } : null; },
        async all() { return { results: stmt.all(...b).map(r => ({ ...r })) }; },
        async run() { return { success: true, ...stmt.run(...b) }; },
      }; },
      async first() { const r = stmt.get(); return r ? { ...r } : null; },
      async all() { return { results: stmt.all().map(r => ({ ...r })) }; },
      async run() { return { success: true, ...stmt.run() }; },
    };
  };
  return { prepare, exec: (s) => db.exec(s), close: () => db.close() };
}

export function makeEnv(extra = {}) {
  return { DB: makeD1(), SITE_HOST: 'infusionraids.github.io', WORKER_HOST: 'infusion-raids.example.workers.dev',
    GUILD_KEY: 'guild-pw', OFFICER_KEY: 'officer-pw', ...extra };
}
