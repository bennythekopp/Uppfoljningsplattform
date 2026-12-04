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
        'SELECT c.id,c.item_id AS itemId,c.body,c.created_at AS createdAt,c.author_email AS authorEmail,COALESCE(u.name,c.author_email) AS authorName FROM comments c LEFT JOIN users u ON u.email=c.author_email WHERE c.student_id=? AND c.deleted_at IS NULL ORDER BY c.created_at ASC',
      )
      .bind(id)
      .all();
    const { results: old } = await db
      .prepare(
        "SELECT item_id AS itemId,comment AS body,updated_at AS createdAt,updated_by AS authorEmail FROM assessments WHERE student_id=? AND comment<>''",
      )
      .bind(id)
      .all();
    const legacy = old.map((r: any) => ({
      id: `legacy:${id}:${r.itemId}`,
      itemId: r.itemId,
      body: r.body,
      createdAt: r.createdAt,
      authorEmail: r.authorEmail,
      authorName: 'Tidigare bedömare',
    }));
    return Response.json([...legacy, ...results].sort((a: any, b: any) => a.createdAt - b.createdAt));
  } catch {
    return error('Kunde inte läsa kommentarer', 503);
  }
}
async function POSTHandler(req: Request) {
  try {
    const user = await currentUser();
    if (!user || user.role === 'Chef') return error('Behörighet saknas', 403);
    const { studentId, itemId, body } = (await req.json()) as { studentId: unknown; itemId: unknown; body: unknown };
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
      typeof body !== 'string' ||
      !body.trim() ||
      body.length > 3000
    )
      return error('Skriv en kommentar på högst 3000 tecken', 400);
    const student = await db.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL').bind(studentId).first();
    if (!student) return error('Eleven finns inte', 404);
    const entry = {
      id: crypto.randomUUID(),
      itemId,
      body: body.trim(),
      createdAt: Date.now(),
      authorEmail: user.email,
      authorName: user.name,
    };
    await db
      .prepare('INSERT INTO comments(id,student_id,item_id,body,created_at,author_email) VALUES(?,?,?,?,?,?)')
      .bind(entry.id, studentId, itemId, entry.body, entry.createdAt, user.email)
      .run();
    return Response.json(entry);
  } catch {
    return error('Kunde inte spara kommentaren', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const user = await currentUser();
    if (!user || !['Administratör', 'Instruktör'].includes(user.role))
      return error('Endast instruktörer och administratörer kan ta bort kommentarer', 403);
    const { id } = (await req.json()) as { id: unknown };
    if (typeof id !== 'string') return error('Kommentar saknas', 400);
    if (id.startsWith('legacy:')) {
      const parts = id.split(':');
      if (parts.length !== 3 || !Number.isInteger(Number(parts[2]))) return error('Ogiltig kommentar', 400);
      const old = await db
        .prepare("UPDATE assessments SET comment='' WHERE student_id=? AND item_id=? AND comment<>''")
        .bind(parts[1], Number(parts[2]))
        .run();
      return old.meta.changes ? Response.json({ ok: true }) : error('Kommentaren finns inte', 404);
    }
    const result = await db
      .prepare('UPDATE comments SET deleted_at=?,deleted_by=? WHERE id=? AND deleted_at IS NULL')
      .bind(Date.now(), user.email, id)
      .run();
    if (!result.meta.changes) return error('Kommentaren finns inte', 404);
    return Response.json({ ok: true });
  } catch {
    return error('Kunde inte ta bort kommentaren', 503);
  }
}

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'Kommentarer');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Kommentarer');

export const GET = secureApi('/api/comments', GETEndpoint);
export const POST = secureApi('/api/comments', POSTEndpoint);
export const DELETE = secureApi('/api/comments', DELETEEndpoint);
