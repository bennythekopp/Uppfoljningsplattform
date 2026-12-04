import 'server-only';
import { iuReminder } from './exam-reminder-date';
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
const transactionContext = new AsyncLocalStorage<pg.PoolClient>();
async function transactionClient() {
  return transactionContext.getStore() || (await getPool().connect());
}
export async function databaseTransaction<T>(work: () => Promise<T>) {
  if (transactionContext.getStore()) return work();
  const client = await getPool().connect();
  const nested = {
    query: ((sql: unknown, ...args: unknown[]) =>
      typeof sql === 'string' && /^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : client.query(sql as string, ...(args as [unknown[]]))) as pg.PoolClient['query'],
    release: () => {},
  } as pg.PoolClient;
  try {
    await client.query('BEGIN');
    const result = await transactionContext.run(nested, work);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
import { archiveStudent } from './student-archive-data';

// Netlify Database provides NETLIFY_DB_URL to build and function runtimes.
// DATABASE_URL also supports a local or separately managed Postgres database.
let pool: pg.Pool | undefined;
function getPool() {
  if (!pool) {
    const connectionString = process.env.NETLIFY_DB_URL || process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Netlify Database is not configured');
    pg.types.setTypeParser(20, value => Number(value)); // milliseconds and small counts
    pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 });
  }
  return pool;
}
export async function removePerson(id: string, source: 'students' | 'personnel') {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    const exists = await client.query(`SELECT id FROM ${source} WHERE id=$1 AND moved_at IS NULL FOR UPDATE`, [id]);
    if (!exists.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query('DELETE FROM comments WHERE student_id=$1', [id]);
    await client.query('DELETE FROM assessments WHERE student_id=$1', [id]);
    await client.query('DELETE FROM students WHERE id=$1', [id]);
    await client.query('DELETE FROM personnel WHERE id=$1', [id]);
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export async function renamePerson(id: string, source: 'students' | 'personnel', name: string) {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT id FROM ${source} WHERE id=$1 AND moved_at IS NULL FOR UPDATE`, [id]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query('UPDATE students SET name=$2 WHERE id=$1', [id, name]);
    await client.query('UPDATE personnel SET name=$2 WHERE id=$1', [id, name]);
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
export async function movePerson(id: string, source: 'students' | 'personnel', actor: string) {
  const destination = source === 'students' ? 'personnel' : 'students';
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT id,name FROM ${source} WHERE id=$1 AND moved_at IS NULL FOR UPDATE`, [id]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return null;
    }
    const { name } = found.rows[0] as { name: string };
    const existing = await client.query(`SELECT id FROM ${destination} WHERE id=$1 FOR UPDATE`, [id]);
    if (existing.rowCount)
      await client.query(`UPDATE ${destination} SET name=$2,moved_at=NULL WHERE id=$1`, [id, name]);
    else
      await client.query(
        `INSERT INTO ${destination}(id,name,created_at,created_by,moved_at) VALUES($1,$2,$3,$4,NULL)`,
        [id, name, Date.now(), actor],
      );
    const eventAt = Date.now();
    if (source === 'students') await archiveStudent(database(client), id, name, actor, eventAt);
    if (source === 'students') {
      // IU 4-mån: reminder 3 months after the approved examination, done at the latest after 4 months.
      const exam = await client.query('SELECT saved_data FROM student_examinations WHERE student_id=$1', [id]);
      const saved = exam.rows[0]?.saved_data;
      if (
        saved?.outcome === 'approved' &&
        Array.isArray(saved.logs) &&
        saved.logs.some((l: { date?: string }) => /^\d{4}-\d{2}-\d{2}$/.test(l?.date || ''))
      ) {
        const r = iuReminder(name, saved.logs);
        await client.query(
          "INSERT INTO panel_items(id,kind,owner_email,data,created_at,updated_at,updated_by) VALUES($1,'reminder',NULL,$2::jsonb,$3,$3,$4) ON CONFLICT(id) DO UPDATE SET data=panel_items.data||jsonb_build_object('title',$5::text,'body',$6::text,'due',$7::text),revision=panel_items.revision+1,updated_at=$3,updated_by=$4",
          [
            'exam-iu-' + id,
            JSON.stringify({ ...r, done: false, completedAt: null, assignee: '', priority: 'normal' }),
            eventAt,
            actor,
            r.title,
            r.body,
            r.due,
          ],
        );
      }
    }
    await client.query(`UPDATE ${source} SET moved_at=$2 WHERE id=$1`, [id, eventAt]);
    await client.query('COMMIT');
    return { id, name };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
export async function removeMoment(id: number, deletedBy: string) {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    if (id >= 1000000) {
      const found = await client.query('SELECT id FROM custom_moments WHERE id=$1 FOR UPDATE', [id - 1000000]);
      if (!found.rowCount) {
        await client.query('ROLLBACK');
        return false;
      }
    } else {
      const found = await client.query('SELECT item_id FROM deleted_moments WHERE item_id=$1', [id]);
      if (found.rowCount) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query('INSERT INTO deleted_moments(item_id,deleted_at,deleted_by) VALUES($1,$2,$3)', [
        id,
        Date.now(),
        deletedBy,
      ]);
    }
    await client.query('DELETE FROM comments WHERE item_id=$1', [id]);
    await client.query('DELETE FROM assessments WHERE item_id=$1', [id]);
    if (id >= 1000000) await client.query('DELETE FROM custom_moments WHERE id=$1', [id - 1000000]);
    else await client.query('DELETE FROM moment_edits WHERE item_id=$1', [id]);
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
function toPostgres(query: string) {
  let index = 0;
  return query
    .replace(/\?/g, () => `$${++index}`)
    .replace(/\bAS\s+([a-z_]*[A-Z][A-Za-z_]*)\b/g, (_, alias) => `AS "${alias}"`)
    .replace(/ORDER BY (\w+\.)?name COLLATE NOCASE/gi, (_, prefix) => `ORDER BY lower(${prefix || ''}name)`)
    .replace(/ORDER BY (\w+\.)?name COLLATE NOCASE/gi, (_, prefix) => `ORDER BY lower(${prefix || ''}name)`);
}
function database(executor: Pick<pg.Pool, 'query'> | pg.PoolClient) {
  return {
    prepare(sql: string) {
      const statement = toPostgres(sql);
      const make = (values: unknown[]) => ({
        async all<T = Record<string, unknown>>() {
          const r = await executor.query(statement, values);
          return { results: r.rows as T[] };
        },
        async first<T = Record<string, unknown>>() {
          const r = await executor.query(statement, values);
          return (r.rows[0] as T | undefined) || null;
        },
        async run() {
          const returning = /^INSERT INTO custom_moments\b/i.test(statement) ? statement + ' RETURNING id' : statement;
          const r = await executor.query(returning, values);
          return { meta: { changes: r.rowCount || 0, last_row_id: r.rows[0]?.id || 0 } };
        },
      });
      return {
        ...make([]),
        bind(...values: unknown[]) {
          return make(values);
        },
      };
    },
  };
}
export const db = database({
  query: (...args: Parameters<pg.Pool['query']>) => (transactionContext.getStore() || getPool()).query(...args),
} as Pick<pg.Pool, 'query'>);
export async function followupTransaction<T>(
  personId: string,
  kind: string,
  work: (connection: ReturnType<typeof database>) => Promise<T>,
): Promise<T> {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify([personId, kind])]);
    const result = await work(database(client));
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export type SimulatorChildInput = { id?: string; title: string; description: string; maxScore: number };
export async function saveSimulatorGroup(
  input: { id?: string; title: string; description: string; scenarioId?: string; children: SimulatorChildInput[] },
  actor: string,
) {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    const now = Date.now(),
      id = input.id || 'sim-group-' + crypto.randomUUID();
    if (input.id) {
      const found = await client.query(
        'SELECT id FROM iu_simulator_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
        [id],
      );
      if (!found.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
    }
    let scenarioId: string | null = null;
    if (input.scenarioId) {
      const scenario = await client.query('SELECT id FROM iu_scenarios WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [
        input.scenarioId,
      ]);
      if (!scenario.rowCount) throw Error('Scenariot finns inte');
      scenarioId = input.scenarioId;
    } else if (!input.id)
      scenarioId =
        (await client.query('SELECT id FROM iu_scenarios WHERE deleted_at IS NULL ORDER BY position,id LIMIT 1'))
          .rows[0]?.id || null;
    const existing = await client.query(
      'SELECT id FROM iu_moments WHERE simulator_group_id=$1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    const allowed = new Set(existing.rows.map(row => row.id));
    if (input.children.some(child => child.id && !allowed.has(child.id)))
      throw Error('Delmomentet tillhör inte momentet');
    if (input.id)
      await client.query(
        'UPDATE iu_simulator_groups SET title=$2,description=$3,updated_at=$4,updated_by=$5,scenario_id=COALESCE($6,scenario_id) WHERE id=$1',
        [id, input.title, input.description, now, actor, scenarioId],
      );
    else
      await client.query(
        'INSERT INTO iu_simulator_groups(id,title,description,position,updated_at,updated_by,scenario_id) SELECT $1,$2,$3,COALESCE(MAX(position),0)+1,$4,$5,$6 FROM iu_simulator_groups',
        [id, input.title, input.description, now, actor, scenarioId],
      );
    const kept: string[] = [];
    for (const [index, child] of input.children.entries()) {
      const childId = child.id || 'iu-' + crypto.randomUUID();
      kept.push(childId);
      if (child.id)
        await client.query(
          'UPDATE iu_moments SET section=$2,title=$3,description=$4,max_score=$5,position=$6,updated_at=$7,updated_by=$8 WHERE id=$1 AND simulator_group_id=$9 AND deleted_at IS NULL',
          [childId, input.title, child.title, child.description, child.maxScore, index + 1, now, actor, id],
        );
      else
        await client.query(
          "INSERT INTO iu_moments(id,kind,section,title,description,max_score,position,updated_at,updated_by,simulator_group_id) VALUES($1,'simulator',$2,$3,$4,$5,$6,$7,$8,$9)",
          [childId, input.title, child.title, child.description, child.maxScore, index + 1, now, actor, id],
        );
    }
    await client.query(
      'UPDATE iu_moments SET deleted_at=$2,updated_at=$2,updated_by=$3 WHERE simulator_group_id=$1 AND deleted_at IS NULL AND NOT(id=ANY($4::text[]))',
      [id, now, actor, kept],
    );
    await client.query('COMMIT');
    return { id };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
export async function deleteSimulatorGroup(id: string, actor: string) {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      'SELECT id FROM iu_simulator_groups WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }
    const now = Date.now();
    await client.query('UPDATE iu_simulator_groups SET deleted_at=$2,updated_at=$2,updated_by=$3 WHERE id=$1', [
      id,
      now,
      actor,
    ]);
    await client.query(
      'UPDATE iu_moments SET deleted_at=$2,updated_at=$2,updated_by=$3 WHERE simulator_group_id=$1 AND deleted_at IS NULL',
      [id, now, actor],
    );
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function moveOperationalCategory(id: string, direction: 'up' | 'down', actor: string) {
  const client = await transactionClient();
  try {
    await client.query('BEGIN');
    // Serialize moves and category mutations before reading the current order.
    await client.query('LOCK TABLE iu_operational_categories IN SHARE ROW EXCLUSIVE MODE');
    const found = await client.query('SELECT id FROM iu_operational_categories ORDER BY position,id');
    const ids = found.rows.map(row => row.id as string),
      index = ids.indexOf(id);
    if (index < 0) {
      await client.query('ROLLBACK');
      return false;
    }
    const destination = index + (direction === 'up' ? -1 : 1);
    if (destination >= 0 && destination < ids.length) {
      [ids[index], ids[destination]] = [ids[destination], ids[index]];
      const now = Date.now();
      for (const [position, categoryId] of ids.entries())
        await client.query('UPDATE iu_operational_categories SET position=$2,updated_at=$3,updated_by=$4 WHERE id=$1', [
          categoryId,
          position + 1,
          now,
          actor,
        ]);
    }
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
