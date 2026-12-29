import { secureApi } from '../../../api-security';
import { auditMutation } from '../../../activity-log';
import { db, followupTransaction } from '../../../database';
import { currentUser, error } from '../../../auth';
import { loadIUTemplate } from '../../../iu-data';
import { loadAnnual } from '../../../iu-followup-server';
import { percentageValue } from '../../../followup-values';
import { mandatoryAreas, examKeys, type AnnualData } from '../../../iu-types';
export const dynamic = 'force-dynamic';
const permitted = (role: string) => role === 'Administratör' || role === 'Instruktör';
const validYear = (year: unknown): year is string => typeof year === 'string' && /^20\d\d$/.test(year);
const validDate = (value: unknown) =>
  value === '' || (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)));
/** Shared for every scenario in the year: Områden till chef, Nyheter och uppdateringar, prov med omprov. */
function validAnnual(value: any, chefIds: Set<string>, previous: AnnualData): value is AnnualData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (typeof value.news !== 'string' || value.news.length > 5000) return false;
  if (
    !value.chef ||
    typeof value.chef !== 'object' ||
    Array.isArray(value.chef) ||
    Object.keys(value.chef).length > 200
  )
    return false;
  for (const [id, answer] of Object.entries<any>(value.chef)) {
    if (!chefIds.has(id) && !(id in previous.chef)) return false;
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
    if (answer.level !== undefined && !['', 'Grön', 'Gul', 'Röd'].includes(answer.level)) return false;
    if (answer.comment !== undefined && (typeof answer.comment !== 'string' || answer.comment.length > 3000))
      return false;
  }
  if (
    !value.exams ||
    typeof value.exams !== 'object' ||
    Object.keys(value.exams).some(k => !(examKeys as readonly string[]).includes(k))
  )
    return false;
  for (const key of examKeys) {
    const attempts = value.exams[key];
    if (!Array.isArray(attempts) || attempts.length > 10) return false;
    for (const a of attempts) {
      if (
        !a ||
        typeof a !== 'object' ||
        typeof a.id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(a.id) ||
        (a.date !== undefined && !validDate(a.date)) ||
        !['', 'approved', 'failed'].includes(a.outcome)
      )
        return false;
      if (typeof a.result !== 'string' || a.result.length > 20 || percentageValue(a.result) === null) return false;
    }
  }
  return true;
}
async function GETEndpoint(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const params = new URL(req.url).searchParams,
      personId = params.get('personId'),
      year = params.get('year');
    if (!personId || !validYear(year)) return error('Ogiltig förfrågan', 400);
    if (!(await db.prepare('SELECT id FROM personnel WHERE id=? AND moved_at IS NULL').bind(personId).first()))
      return error('Personal finns inte', 404);
    return Response.json(await loadAnnual(db, personId, year));
  } catch {
    return error('Kunde inte läsa områden till chef och provresultat. Kontrollera databasuppdatering 0052.', 503);
  }
}
async function PUTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { personId, year, data, revision } = await req.json().catch(() => ({}));
    if (
      typeof personId !== 'string' ||
      !personId ||
      !validYear(year) ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      return error('Ogiltig förfrågan', 400);
    return await followupTransaction(personId, 'annual:' + year, async connection => {
      if (
        !(await connection.prepare('SELECT id FROM personnel WHERE id=? AND moved_at IS NULL').bind(personId).first())
      )
        return error('Personal finns inte', 404);
      const previous = await loadAnnual(connection, personId, year);
      if (previous.revision !== revision)
        return error(
          'Områden till chef eller provresultat har ändrats av någon annan. Ladda om sidan innan du fortsätter.',
          409,
        );
      const chefIds = new Set(mandatoryAreas(await loadIUTemplate(connection)).map(a => a.id));
      if (!validAnnual(data, chefIds, previous.data))
        return error('Kontrollera bedömningarna och att provresultat anges i procent mellan 0 och 100.', 400);
      const clean: AnnualData = {
        news: data.news,
        chef: Object.fromEntries(
          Object.entries(data.chef).map(([id, a]) => [id, { level: a.level || '', comment: a.comment || '' }]),
        ),
        exams: Object.fromEntries(
          examKeys.map(k => [
            k,
            data.exams[k].map(a => ({ id: a.id, result: percentageValue(a.result) ?? '', outcome: a.outcome })),
          ]),
        ) as AnnualData['exams'],
      };
      const next = revision + 1,
        now = Date.now();
      await connection
        .prepare(
          'INSERT INTO personnel_annual_reviews(personnel_id,year,data,revision,updated_at,updated_by) VALUES(?,?,?::jsonb,?,?,?) ON CONFLICT(personnel_id,year) DO UPDATE SET data=EXCLUDED.data,revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by',
        )
        .bind(personId, year, JSON.stringify(clean), next, now, u.email)
        .run();
      return Response.json({ revision: next, data: clean });
    });
  } catch {
    return error('Kunde inte spara områden till chef och provresultat. Kontrollera databasuppdatering 0052.', 503);
  }
}
export const GET = secureApi('/api/personnel/annual', GETEndpoint);
export const PUT = secureApi('/api/personnel/annual', (req: Request) =>
  auditMutation(req, PUTHandler, 'Individuell uppföljning'),
);
