import { secureApi } from '../../../api-security';
import { auditMutation } from '../../../activity-log';
import { stockholmYear } from '../../../followup-status';
import { db, followupTransaction } from '../../../database';
import { currentUser, error } from '../../../auth';
import { followupTemplate, annualSnapshot } from '../../../iu-followup-server';
import { isScenarioKind, validFollowupKind } from '../../../iu-types';
import type { IUTemplate } from '../../../iu-types';
import { percentageValue } from '../../../followup-values';
export const dynamic = 'force-dynamic';
const permitted = (role: string) => role === 'Administratör' || role === 'Instruktör';
import { validAnswers } from '../../../followup-validation';
async function GETEndpoint(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const personId = new URL(req.url).searchParams.get('personId');
    if (!personId) return error('Personal saknas', 400);
    const exists = await db.prepare('SELECT id FROM personnel WHERE id=? AND moved_at IS NULL').bind(personId).first();
    if (!exists) return error('Personal finns inte', 404);
    const { results } = await db
      .prepare(
        'SELECT f.id,f.personnel_id AS personnelId,f.kind,f.followup_date AS followupDate,f.responsible,f.detail,f.summary,f.news,f.completed,f.outcome,f.template_snapshot AS templateSnapshot,f.local_result AS localResult,f.annual_snapshot AS annualSnapshot,f.central_result AS centralResult,f.answers,f.created_at AS createdAt,f.updated_at AS updatedAt,f.updated_by AS updatedBy,COALESCE(u.name,f.updated_by) AS updatedByName FROM personnel_followups f LEFT JOIN users u ON u.email=f.updated_by WHERE f.personnel_id=? ORDER BY f.followup_date DESC,f.created_at DESC',
      )
      .bind(personId)
      .all();
    return Response.json(results);
  } catch {
    return error('Kunde inte läsa uppföljningar', 503);
  }
}
async function POSTHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const {
      id,
      personId,
      kind,
      followupDate,
      responsible,
      detail,
      summary,
      news,
      localResult,
      centralResult,
      outcome,
      answers,
      draftRevision,
    } = await req.json();
    if (
      !Number.isSafeInteger(draftRevision) ||
      draftRevision < 0 ||
      typeof personId !== 'string' ||
      !personId ||
      !validFollowupKind(kind) ||
      typeof followupDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(followupDate) ||
      !Number.isFinite(Date.parse(followupDate)) ||
      typeof responsible !== 'string' ||
      !responsible.trim() ||
      responsible.length > 120 ||
      typeof detail !== 'string' ||
      detail.length > 300 ||
      typeof summary !== 'string' ||
      summary.length > 5000 ||
      typeof news !== 'string' ||
      news.length > 5000 ||
      typeof localResult !== 'string' ||
      localResult.length > 300 ||
      typeof centralResult !== 'string' ||
      centralResult.length > 300 ||
      !['', 'approved', 'requires_completion'].includes(outcome)
    )
      return error('Ogiltig uppföljning', 400);
    return await followupTransaction(personId, kind, async db => {
      const draft = await db
        .prepare('SELECT form,revision FROM personnel_followup_drafts WHERE personnel_id=? AND kind=?')
        .bind(personId, kind)
        .first<{ form: { templateSnapshot?: IUTemplate } | null; revision: number }>();
      if (draftRevision !== (draft?.revision || 0))
        return error('Uppföljningen har ändrats av någon annan. Ladda om sidan innan du fortsätter.', 409);
      const person = await db
        .prepare('SELECT id FROM personnel WHERE id=? AND moved_at IS NULL')
        .bind(personId)
        .first();
      if (!person) return error('Personal finns inte', 404);
      const previous = id
        ? await db
            .prepare(
              'SELECT responsible,local_result AS localResult,central_result AS centralResult,template_snapshot AS templateSnapshot,annual_snapshot IS NOT NULL AS hasAnnual FROM personnel_followups WHERE id=? AND personnel_id=? AND kind=?',
            )
            .bind(id, personId, kind)
            .first<{
              responsible: string;
              localResult: string;
              hasAnnual?: boolean;
              centralResult: string;
              templateSnapshot: IUTemplate | null;
            }>()
        : null;
      if (id && !previous) return error('Uppföljningen finns inte', 404);
      const templateSnapshot =
        previous?.templateSnapshot || draft?.form?.templateSnapshot || (await followupTemplate(db, kind));
      if (!templateSnapshot) return error('Scenariot finns inte längre.', 404);
      // Scenario and new Operativ protocols carry the shared base (chef areas, news, tests) for printing.
      // Operativ protocols saved before keep their own chef areas and news.
      const annual =
        isScenarioKind(kind) || (kind === 'op' && (!id || previous?.hasAnnual))
          ? await annualSnapshot(db, personId, followupDate.slice(0, 4))
          : null;
      if (!validAnswers(kind, answers, templateSnapshot)) return error('Ogiltiga bedömningar', 400);
      const selectedResponsible = await db
        .prepare(
          "SELECT name FROM users WHERE name=? AND disabled_at IS NULL AND role IN ('Administratör','Instruktör')",
        )
        .bind(responsible.trim())
        .first();
      if (!selectedResponsible && previous?.responsible !== responsible.trim())
        return error('Välj en instruktör eller administratör som ansvarig', 400);
      const localPercent = percentageValue(localResult),
        centralPercent = percentageValue(centralResult);
      if (
        (localPercent === null && previous?.localResult !== localResult) ||
        (centralPercent === null && previous?.centralResult !== centralResult)
      )
        return error('Provresultat ska anges i procent mellan 0 och 100', 400);
      const storedLocal = localPercent ?? localResult,
        storedCentral = centralPercent ?? centralResult;
      const completed = outcome === 'approved';
      const now = Date.now(),
        recordId = typeof id === 'string' && id ? id : crypto.randomUUID();
      if (id) {
        const updated = await db
          .prepare(
            'UPDATE personnel_followups SET followup_date=?,responsible=?,detail=?,summary=?,news=?,local_result=?,central_result=?,completed=?,outcome=?,answers=?::jsonb,template_snapshot=?::jsonb,annual_snapshot=?::jsonb,updated_at=?,updated_by=? WHERE id=? AND personnel_id=? AND kind=?',
          )
          .bind(
            followupDate,
            responsible.trim(),
            detail.trim(),
            summary.trim(),
            news.trim(),
            storedLocal,
            storedCentral,
            completed,
            outcome,
            JSON.stringify(answers),
            JSON.stringify(templateSnapshot),
            annual ? JSON.stringify(annual) : null,
            now,
            u.email,
            id,
            personId,
            kind,
          )
          .run();
        if (!updated.meta.changes) return error('Uppföljningen finns inte', 404);
      } else
        await db
          .prepare(
            'INSERT INTO personnel_followups(id,personnel_id,kind,followup_date,responsible,detail,summary,news,local_result,central_result,completed,outcome,answers,template_snapshot,annual_snapshot,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,?::jsonb,?,?,?)',
          )
          .bind(
            recordId,
            personId,
            kind,
            followupDate,
            responsible.trim(),
            detail.trim(),
            summary.trim(),
            news.trim(),
            storedLocal,
            storedCentral,
            completed,
            outcome,
            JSON.stringify(answers),
            JSON.stringify(templateSnapshot),
            annual ? JSON.stringify(annual) : null,
            now,
            now,
            u.email,
          )
          .run();
      await db
        .prepare(
          'INSERT INTO personnel_followup_drafts(personnel_id,kind,form,draft_year,revision,updated_at,updated_by) VALUES(?,?,NULL,?,?,?,?) ON CONFLICT(personnel_id,kind) DO UPDATE SET form=NULL,revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by',
        )
        .bind(personId, kind, followupDate.slice(0, 4), draftRevision + 1, now, u.email)
        .run();
      return Response.json({
        draftRevision: draftRevision + 1,
        id: recordId,
        personnelId: personId,
        kind,
        followupDate,
        responsible: responsible.trim(),
        detail: detail.trim(),
        summary: summary.trim(),
        news: news.trim(),
        localResult: storedLocal,
        centralResult: storedCentral,
        completed,
        outcome,
        answers,
        templateSnapshot,
        annualSnapshot: annual,
        updatedAt: now,
        updatedBy: u.email,
        updatedByName: u.name,
      });
    });
  } catch {
    return error('Kunde inte spara uppföljningen', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !permitted(u.role)) return error('Behörighet saknas', 403);
    const { personId, kind, id, revision } = await req.json();
    if (
      typeof personId !== 'string' ||
      !validFollowupKind(kind) ||
      (id !== undefined && (typeof id !== 'string' || !id)) ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      return error('Ogiltig bedömning', 400);
    return await followupTransaction(personId, kind, async c => {
      if (
        !(await c.prepare('SELECT id FROM personnel WHERE id=? AND moved_at IS NULL FOR UPDATE').bind(personId).first())
      )
        return error('Personal finns inte', 404);
      const old = await c
        .prepare('SELECT revision,form FROM personnel_followup_drafts WHERE personnel_id=? AND kind=?')
        .bind(personId, kind)
        .first<{ revision: number; form: { id?: string } | null }>();
      if ((old?.revision || 0) !== revision)
        return error('Uppföljningen har ändrats av någon annan. Ladda om sidan.', 409);
      if (id) {
        const removed = await c
          .prepare('DELETE FROM personnel_followups WHERE id=? AND personnel_id=? AND kind=?')
          .bind(id, personId, kind)
          .run();
        if (!removed.meta.changes) return error('Protokollet finns inte', 404);
      }
      const clearedDraft = !id || !old?.form || old.form.id === id;
      const form = clearedDraft ? null : old?.form;
      await c
        .prepare(
          'INSERT INTO personnel_followup_drafts(personnel_id,kind,form,draft_year,revision,updated_at,updated_by) VALUES(?,?,?::jsonb,?,?,?,?) ON CONFLICT(personnel_id,kind) DO UPDATE SET form=EXCLUDED.form,revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by',
        )
        .bind(personId, kind, form ? JSON.stringify(form) : null, stockholmYear(), revision + 1, Date.now(), u.email)
        .run();
      return Response.json({ revision: revision + 1, clearedDraft });
    });
  } catch {
    return error('Kunde inte ta bort uppföljningen', 503);
  }
}

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'Individuell uppföljning');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Individuell uppföljning');

export const GET = secureApi('/api/personnel/followups', GETEndpoint);
export const POST = secureApi('/api/personnel/followups', POSTEndpoint);
export const DELETE = secureApi('/api/personnel/followups', DELETEEndpoint);
