import { secureApi } from '../../../api-security';
import { auditMutation } from '../../../activity-log';
import { db } from '../../../database';
import { currentUser, error } from '../../../auth';
import { loadScenarios } from '../../../iu-data';
export const dynamic = 'force-dynamic';
const permitted = (role: string) => role === 'Administratör' || role === 'Instruktör';
function input(value: any, editing: boolean) {
  if (!value || typeof value !== 'object') return null;
  if (editing && (typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value.id))) return null;
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 180) return null;
  if (value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 10000))
    return null;
  if (!Number.isInteger(value.passingScore) || value.passingScore < 0 || value.passingScore > 100000) return null;
  if (value.assessment !== undefined && !['score', 'level'].includes(value.assessment)) return null;
  return {
    id: value.id as string,
    title: value.title.trim() as string,
    description: (value.description || '').trim() as string,
    passingScore: value.passingScore as number,
    assessment: (value.assessment || 'score') as 'score' | 'level',
  };
}
async function GETEndpoint() {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    return Response.json(await loadScenarios());
  } catch {
    return error('Kunde inte läsa scenarier', 503);
  }
}
async function POSTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const v = input(await req.json().catch(() => null), false);
    if (!v) return error('Ange scenariots namn och godkäntgräns', 400);
    const id = 'scenario-' + crypto.randomUUID(),
      now = Date.now();
    await db
      .prepare(
        'INSERT INTO iu_scenarios(id,title,description,passing_score,assessment,position,created_at,updated_at,updated_by) SELECT ?,?,?,?,?,COALESCE(MAX(position),0)+1,?,?,? FROM iu_scenarios',
      )
      .bind(id, v.title, v.description, v.passingScore, v.assessment, now, now, u.email)
      .run();
    return Response.json({ id });
  } catch {
    return error('Kunde inte spara scenariot', 503);
  }
}
async function PUTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const v = input(await req.json().catch(() => null), true);
    if (!v) return error('Ange scenariots namn och godkäntgräns', 400);
    const result = await db
      .prepare(
        'UPDATE iu_scenarios SET title=?,description=?,passing_score=?,assessment=?,updated_at=?,updated_by=? WHERE id=? AND deleted_at IS NULL',
      )
      .bind(v.title, v.description, v.passingScore, v.assessment, Date.now(), u.email, v.id)
      .run();
    return result.meta.changes ? Response.json({ id: v.id }) : error('Scenariot finns inte', 404);
  } catch {
    return error('Kunde inte spara scenariot', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { id } = await req.json().catch(() => ({}));
    if (typeof id !== 'string' || !id) return error('Scenario saknas', 400);
    const left = await db
      .prepare('SELECT count(*) AS n FROM iu_scenarios WHERE deleted_at IS NULL AND id<>?')
      .bind(id)
      .first<{ n: number }>();
    if (!Number(left?.n)) return error('Det måste finnas minst ett scenario.', 400);
    if (
      await db
        .prepare('SELECT id FROM iu_simulator_groups WHERE scenario_id=? AND deleted_at IS NULL LIMIT 1')
        .bind(id)
        .first()
    )
      return error('Ta bort eller flytta scenariots moment först.', 409);
    const result = await db
      .prepare('UPDATE iu_scenarios SET deleted_at=?,updated_at=?,updated_by=? WHERE id=? AND deleted_at IS NULL')
      .bind(Date.now(), Date.now(), u.email, id)
      .run();
    return result.meta.changes ? Response.json({ ok: true }) : error('Scenariot finns inte', 404);
  } catch {
    return error('Kunde inte ta bort scenariot', 503);
  }
}
export const GET = secureApi('/api/personnel/scenarios', GETEndpoint);
export const POST = secureApi('/api/personnel/scenarios', (req: Request) =>
  auditMutation(req, POSTHandler, 'Simulatorunderlag'),
);
export const PUT = secureApi('/api/personnel/scenarios', (req: Request) =>
  auditMutation(req, PUTHandler, 'Simulatorunderlag'),
);
export const DELETE = secureApi('/api/personnel/scenarios', (req: Request) =>
  auditMutation(req, DELETEHandler, 'Simulatorunderlag'),
);
