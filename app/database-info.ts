import 'server-only';
import { db } from './database';
import { expectedMigrations } from './migration-list';
/** Which database this deploy talks to: Netlify Database gives every deploy preview its own copy. */
export function databaseProvider(): 'netlify' | 'custom' | 'none' {
  return process.env.NETLIFY_DB_URL ? 'netlify' : process.env.DATABASE_URL ? 'custom' : 'none';
}
export const deployContext = () => process.env.NEXT_PUBLIC_DEPLOY_CONTEXT || 'local';
export async function databaseStatus() {
  let applied: string[] = [],
    tracking = true;
  try {
    applied = (await db.prepare('SELECT id FROM tc_schema_versions ORDER BY id').all<{ id: string }>()).results.map(
      r => r.id,
    );
  } catch {
    tracking = false;
  }
  const known = new Set(applied),
    pending = expectedMigrations.filter(name => !known.has(name));
  return {
    provider: databaseProvider(),
    context: deployContext(),
    tracking,
    expected: expectedMigrations.length,
    latestExpected: expectedMigrations.at(-1) || '',
    latestApplied: applied.filter(a => (expectedMigrations as readonly string[]).includes(a)).at(-1) || '',
    pending: tracking ? pending : [...pending],
    unknown: applied.filter(a => !(expectedMigrations as readonly string[]).includes(a)),
  };
}
