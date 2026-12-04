import { secureApi } from '../../api-security';
import { auditMutation } from '../../activity-log';
import { db } from '../../database';
import { currentUser, error } from '../../auth';
import base from '../../items.json';
export const dynamic = 'force-dynamic';
async function GETEndpoint(req: Request) {
  try {
    if (!(await currentUser())) return error('Behörighet saknas', 403);
    const id = new URL(req.url).searchParams.get('studentId');
    if (!id) return error('Elev saknas', 400);
    if (!(await db.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL').bind(id).first()))
      return error('Eleven finns inte', 404);
    const { results } = await db
      .prepare(
        'SELECT a.item_id AS itemId,a.level,a.updated_at AS updatedAt,a.updated_by AS updatedBy,COALESCE(u.name,a.updated_by) AS updatedByName FROM assessments a LEFT JOIN users u ON u.email=a.updated_by WHERE a.student_id=?',
      )
      .bind(id)
      .all();
    return Response.json(results);
  } catch {
    return error('Kunde inte läsa bedömningar', 503);
  }
}
async function PUTHandler(req: Request) {
  try {
    const user = await currentUser();
    if (!user || user.role === 'Chef') return error('Behörighet saknas', 403);
    const { studentId, itemId, level } = (await req.json()) as { studentId: unknown; itemId: unknown; level: unknown };
    if (
      typeof studentId !== 'string' ||
      typeof itemId !== 'number' ||
      !(itemId >= 1000000
        ? await db
            .prepare('SELECT id FROM custom_moments WHERE id=?')
            .bind(itemId - 1000000)
            .first()
        : base.some(i => i.id === itemId) &&
          !(await db.prepare('SELECT item_id FROM deleted_moments WHERE item_id=?').bind(itemId).first())) ||
      typeof level !== 'string' ||
      !['', 'Grön', 'Gul', 'Röd'].includes(level)
    )
      return error('Ogiltig bedömning', 400);
    const student = await db
      .prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL FOR UPDATE')
      .bind(studentId)
      .first();
    if (!student) return error('Eleven finns inte', 404);
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO assessments(student_id,item_id,level,comment,updated_at,updated_by) VALUES(?,?,?,'',?,?) ON CONFLICT(student_id,item_id) DO UPDATE SET level=excluded.level,updated_at=excluded.updated_at,updated_by=excluded.updated_by",
      )
      .bind(studentId, itemId, level, now, user.email)
      .run();
    return Response.json({ itemId, level, updatedAt: now, updatedBy: user.email, updatedByName: user.name });
  } catch {
    return error('Kunde inte spara bedömningen', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !['Administratör', 'Instruktör'].includes(u.role)) return error('Behörighet saknas', 403);
    const { studentId, itemId, category } = await req.json();
    if (
      typeof studentId !== 'string' ||
      (itemId !== undefined && !Number.isSafeInteger(itemId)) ||
      (itemId === undefined && !['System E2', 'System M', 'Övrigt'].includes(category))
    )
      return error('Välj moment eller flik', 400);
    if (!(await db.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL').bind(studentId).first()))
      return error('Eleven finns inte', 404);
    const edits = (
        await db.prepare('SELECT item_id AS id,category FROM moment_edits').all<{ id: number; category: string }>()
      ).results,
      custom = (await db.prepare('SELECT id,category FROM custom_moments').all<{ id: number; category: string }>())
        .results;
    const ids =
      itemId !== undefined
        ? [itemId]
        : [
            ...base.filter(i => (edits.find(e => e.id === i.id)?.category || 'System E2') === category).map(i => i.id),
            ...custom.filter(i => i.category === category).map(i => i.id + 1000000),
          ];
    await db
      .prepare('DELETE FROM assessments WHERE student_id=? AND item_id=ANY(?::integer[])')
      .bind(studentId, ids)
      .run();
    await db
      .prepare(
        'UPDATE comments SET deleted_at=?,deleted_by=? WHERE student_id=? AND item_id=ANY(?::integer[]) AND deleted_at IS NULL',
      )
      .bind(Date.now(), u.email, studentId, ids)
      .run();
    return Response.json({ ok: true, ids });
  } catch {
    return error('Kunde inte ta bort bedömningen', 503);
  }
}

const PUTEndpoint = (req: Request) => auditMutation(req, PUTHandler, 'Bedömning');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Bedömning');

export const GET = secureApi('/api/assessments', GETEndpoint);
export const PUT = secureApi('/api/assessments', PUTEndpoint);
export const DELETE = secureApi('/api/assessments', DELETEEndpoint);
