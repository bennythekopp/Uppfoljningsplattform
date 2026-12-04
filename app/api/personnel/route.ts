import { secureApi } from '../../api-security';
import { auditMutation } from '../../activity-log';
import { db, removePerson, renamePerson } from '../../database';
import { currentUser, error } from '../../auth';
import { stockholmYear } from '../../followup-status';
export const dynamic = 'force-dynamic';
const permitted = (role: string) => role === 'Administratör' || role === 'Instruktör';
async function GETEndpoint() {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const year = stockholmYear();
    // Latest protocol per part ('op', 'simulator' or 'scenario:<id>'); required completions carry over between years.
    const { results: rows } = await db
      .prepare(
        "SELECT p.id,p.name,p.created_at AS createdAt,f.kind,f.outcome FROM personnel p LEFT JOIN iu_annual_resets r ON r.year=? LEFT JOIN LATERAL (SELECT kind,CASE WHEN outcome='requires_completion' THEN outcome WHEN followup_date LIKE ? AND updated_at>COALESCE(r.reset_at,0) THEN outcome ELSE NULL END AS outcome FROM (SELECT DISTINCT ON (kind) kind,outcome,followup_date,updated_at FROM personnel_followups WHERE personnel_id=p.id ORDER BY kind,followup_date DESC,created_at DESC,id DESC) latest) f ON true WHERE p.moved_at IS NULL ORDER BY p.name COLLATE NOCASE",
      )
      .bind(year, year + '-%')
      .all<{ id: string; name: string; createdAt: number; kind: string | null; outcome: string | null }>();
    const { results: drafts } = await db
      .prepare(
        'SELECT personnel_id AS personId,kind,draft_year AS year FROM personnel_followup_drafts WHERE form IS NOT NULL',
      )
      .all<{ personId: string; kind: string; year: string }>();
    const people = new Map<
      string,
      {
        id: string;
        name: string;
        createdAt: number;
        outcomes: Record<string, string | null>;
        draftYears: Record<string, string>;
      }
    >();
    for (const row of rows) {
      const person = people.get(row.id) || {
        id: row.id,
        name: row.name,
        createdAt: row.createdAt,
        outcomes: {},
        draftYears: {},
      };
      if (row.kind) person.outcomes[row.kind] = row.outcome;
      people.set(row.id, person);
    }
    for (const draft of drafts) {
      const person = people.get(draft.personId);
      if (person) person.draftYears[draft.kind] = draft.year;
    }
    return Response.json(
      [...people.values()].map(person => ({
        ...person,
        statusYear: year,
        completed: person.outcomes.op === 'approved' && person.outcomes.simulator === 'approved',
        opOutcome: person.outcomes.op ?? null,
        simulatorOutcome: person.outcomes.simulator ?? null,
        opDraftYear: person.draftYears.op,
        simulatorDraftYear: person.draftYears.simulator,
      })),
    );
  } catch {
    return error('Kunde inte läsa personal', 503);
  }
}
async function POSTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { name } = await req.json();
    if (typeof name !== 'string' || !name.trim() || name.length > 120) return error('Ange namn', 400);
    const id = crypto.randomUUID(),
      now = Date.now();
    await db
      .prepare('INSERT INTO personnel(id,name,created_at,created_by) VALUES(?,?,?,?)')
      .bind(id, name.trim(), now, u.email)
      .run();
    return Response.json({ id, name: name.trim(), createdAt: now });
  } catch {
    return error('Kunde inte spara personal', 503);
  }
}
async function PUTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { id, name } = (await req.json()) as { id: unknown; name: unknown };
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() || name.length > 120)
      return error('Ogiltigt namn', 400);
    if (!(await renamePerson(id, 'personnel', name.trim()))) return error('Personen finns inte', 404);
    return Response.json({ id, name: name.trim() });
  } catch {
    return error('Kunde inte ändra namnet', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { id } = await req.json();
    if (typeof id !== 'string' || !id) return error('Personal saknas', 400);
    if (!(await removePerson(id, 'personnel'))) return error('Personal finns inte', 404);
    return Response.json({ ok: true });
  } catch {
    return error('Kunde inte ta bort personal', 503);
  }
}

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'Personal');

const PUTEndpoint = (req: Request) => auditMutation(req, PUTHandler, 'Personal');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Personal');

export const GET = secureApi('/api/personnel', GETEndpoint);
export const POST = secureApi('/api/personnel', POSTEndpoint);
export const PUT = secureApi('/api/personnel', PUTEndpoint);
export const DELETE = secureApi('/api/personnel', DELETEEndpoint);
