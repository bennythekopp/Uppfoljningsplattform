import { secureApi } from '../../../api-security';
import { auditMutation } from '../../../activity-log';
import { db } from '../../../database';
import { currentUser, error } from '../../../auth';
import {
  loadIUMoments,
  loadSimulatorGroups,
  loadOperationalCategories,
  loadScenarios,
  operativeHidden,
} from '../../../iu-data';
import { buildIUTemplate } from '../../../iu-types';
export const dynamic = 'force-dynamic';
const permitted = (role: string) => ['Administratör', 'Instruktör'].includes(role);
async function GETEndpoint() {
  try {
    const user = await currentUser();
    if (!user || !permitted(user.role)) return error('Behörighet saknas', 403);
    const moments = await loadIUMoments(),
      simulatorGroups = await loadSimulatorGroups(moments);
    const operationalCategories = await loadOperationalCategories(),
      scenarios = await loadScenarios();
    return Response.json({
      moments,
      simulatorGroups,
      operationalCategories,
      scenarios,
      template: {
        ...buildIUTemplate(moments, simulatorGroups, operationalCategories, scenarios),
        operativeHidden: await operativeHidden(),
      },
    });
  } catch {
    return error('Kunde inte läsa IU-moment', 503);
  }
}
async function save(req: Request, editing: boolean) {
  try {
    const user = await currentUser();
    if (!user || !permitted(user.role)) return error('Behörighet saknas', 403);
    const { id, kind, section, title, description, maxScore, operationalCategoryId } = await req.json();
    if (
      (editing && (typeof id !== 'string' || !id)) ||
      kind !== 'op' ||
      typeof section !== 'string' ||
      !section.trim() ||
      section.length > 180 ||
      (kind === 'op' && !['op', 'chef'].includes(section)) ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 180 ||
      typeof description !== 'string' ||
      description.length > 10000 ||
      (kind === 'simulator' && (!Number.isInteger(maxScore) || maxScore < 0 || maxScore > 1000))
    )
      return error('Kontrollera rubrik, område och maxpoäng', 400);
    if (
      operationalCategoryId !== undefined &&
      operationalCategoryId !== null &&
      (typeof operationalCategoryId !== 'string' || !operationalCategoryId)
    )
      return error('Ogiltig kategori', 400);
    const categoryId = operationalCategoryId || null;
    if (
      categoryId &&
      !(await db.prepare('SELECT id FROM iu_operational_categories WHERE id=?').bind(categoryId).first())
    )
      return error('Kategorin finns inte', 400);
    const momentId = editing ? id : 'iu-' + crypto.randomUUID();
    if (editing) {
      const result = await db
        .prepare(
          "UPDATE iu_moments SET kind=?,section=?,title=?,description=?,max_score=?,operational_category_id=?,updated_at=?,updated_by=? WHERE id=? AND kind='op' AND deleted_at IS NULL",
        )
        .bind(
          kind,
          section.trim(),
          title.trim(),
          description.trim(),
          kind === 'simulator' ? maxScore : null,
          categoryId,
          Date.now(),
          user.email,
          id,
        )
        .run();
      if (!result.meta.changes) return error('Momentet finns inte', 404);
    } else
      await db
        .prepare(
          'INSERT INTO iu_moments(id,kind,section,title,description,max_score,operational_category_id,position,updated_at,updated_by) SELECT ?,?,?,?,?,?,?,COALESCE(MAX(position),0)+1,?,? FROM iu_moments',
        )
        .bind(
          momentId,
          kind,
          section.trim(),
          title.trim(),
          description.trim(),
          kind === 'simulator' ? maxScore : null,
          categoryId,
          Date.now(),
          user.email,
        )
        .run();
    return Response.json({
      id: momentId,
      kind,
      section: section.trim(),
      title: title.trim(),
      description: description.trim(),
      maxScore: kind === 'simulator' ? maxScore : null,
      operationalCategoryId: categoryId,
    });
  } catch {
    return error('Kunde inte spara IU-momentet', 503);
  }
}
async function POSTHandler(req: Request) {
  return save(req, false);
}
async function PUTHandler(req: Request) {
  return save(req, true);
}
async function DELETEHandler(req: Request) {
  try {
    const user = await currentUser();
    if (!user || !permitted(user.role)) return error('Behörighet saknas', 403);
    const { id } = await req.json();
    if (typeof id !== 'string' || !id) return error('Moment saknas', 400);
    const result = await db
      .prepare(
        "UPDATE iu_moments SET deleted_at=?,updated_at=?,updated_by=? WHERE id=? AND kind='op' AND deleted_at IS NULL",
      )
      .bind(Date.now(), Date.now(), user.email, id)
      .run();
    if (!result.meta.changes) return error('Momentet finns inte', 404);
    return Response.json({ ok: true });
  } catch {
    return error('Kunde inte ta bort IU-momentet', 503);
  }
}

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'IU-underlag');

const PUTEndpoint = (req: Request) => auditMutation(req, PUTHandler, 'IU-underlag');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'IU-underlag');

export const GET = secureApi('/api/personnel/moments', GETEndpoint);
export const POST = secureApi('/api/personnel/moments', POSTEndpoint);
export const PUT = secureApi('/api/personnel/moments', PUTEndpoint);
export const DELETE = secureApi('/api/personnel/moments', DELETEEndpoint);
