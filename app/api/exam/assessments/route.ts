import { normalizeExamResults } from '../../../exam-results-values';
import { secureApi } from '../../../api-security';
import { auditMutation } from '../../../activity-log';
import { currentUser, error } from '../../../auth';
import { db, followupTransaction } from '../../../database';
import { canReadKP, canEditKP } from '../../../kp-data';
import { loadExamTemplate, validExamData } from '../../../exam-data';
import type { ExamRecord, ExamData } from '../../../exam-types';
export const dynamic = 'force-dynamic';
async function GETEndpoint(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !canReadKP(u.role)) return error('Behörighet saknas', 403);
    const id = new URL(req.url).searchParams.get('studentId');
    if (!id || !(await db.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL').bind(id).first()))
      return error('Eleven finns inte', 404);
    const template = await loadExamTemplate(),
      record = await db
        .prepare(
          'SELECT a.data,a.saved_data AS savedData,a.is_draft AS isDraft,a.revision,a.updated_at AS updatedAt,COALESCE(u.name,a.updated_by) AS updatedByName FROM student_examinations a LEFT JOIN users u ON u.email=a.updated_by WHERE student_id=?',
        )
        .bind(id)
        .first<ExamRecord>();
    if (record) {
      const moments = template.flatMap(g => g.moments);
      record.data = {
        ...record.data,
        answers: Object.fromEntries(
          Object.entries(record.data.answers)
            .filter(([id]) => moments.some(m => m.id === id))
            .map(([id, a]) => [
              id,
              {
                ...a,
                checked: a.checked.filter(child => moments.find(m => m.id === id)!.children.some(c => c.id === child)),
              },
            ]),
        ),
      };
    }
    const { results: assessors } = await db
      .prepare(
        "SELECT name FROM users WHERE disabled_at IS NULL AND role IN ('Administratör','Instruktör') ORDER BY name COLLATE NOCASE",
      )
      .all();
    return Response.json({ template, record, assessors });
  } catch {
    return error('Kunde inte läsa Examen', 503);
  }
}
async function PUTHandler(req: Request) {
  return write(req, true);
}
async function POSTHandler(req: Request) {
  return write(req, false);
}
async function write(req: Request, isDraft: boolean) {
  try {
    const u = await currentUser();
    if (!u || !canEditKP(u.role)) return error('Behörighet saknas', 403);
    const { studentId, revision, data } = (await req.json()) as { studentId: string; revision: number; data: ExamData };
    if (typeof studentId !== 'string' || !studentId || !Number.isSafeInteger(revision) || revision < 0)
      return error('Ogiltig bedömning', 400);
    return await followupTransaction('exam', 'template', async c => {
      if (
        !(await c.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL FOR UPDATE').bind(studentId).first())
      )
        return error('Eleven finns inte', 404);
      const old = await c
        .prepare(
          'SELECT data,saved_data AS savedData,is_draft AS isDraft,revision FROM student_examinations WHERE student_id=?',
        )
        .bind(studentId)
        .first<ExamRecord>();
      if ((old?.revision || 0) !== revision)
        return error('Examen har ändrats av någon annan. Kopiera dina ändringar och ladda om sidan.', 409);
      const template = await loadExamTemplate(c);
      if (!validExamData(data, template))
        return error(
          'Kontrollera datum, ansvarig, bedömningsmoment och att provresultaten är mellan 0 och 100 procent.',
          400,
        );
      if (!isDraft && (!data.outcome || !data.logs.length))
        return error('Lägg till minst ett genomförande och välj Godkänd eller Komplettering krävs.', 400);
      const names = (
        await c
          .prepare("SELECT name FROM users WHERE disabled_at IS NULL AND role IN ('Administratör','Instruktör')")
          .all<{ name: string }>()
      ).results.map(a => a.name);
      for (const name of [data.session.assessor, data.session.coAssessor])
        if (
          name &&
          !names.includes(name) &&
          name !== old?.data.session.assessor &&
          name !== old?.data.session.coAssessor
        )
          return error('Välj en ansvarig från listan.', 400);
      for (const log of old?.data.logs || []) {
        const next = data.logs.find(l => l.id === log.id);
        if (
          !next ||
          (['id', 'date', 'part', 'route', 'scenarioId', 'scenarioTitle', 'assessor', 'coAssessor'] as const).some(
            k => next[k] !== log[k],
          )
        )
          return error('Sparade genomförandeloggar får inte ändras.', 400);
      }
      for (const log of data.logs.filter(l => !old?.data.logs.some(previous => previous.id === l.id))) {
        if (!names.includes(log.assessor) || (log.coAssessor && !names.includes(log.coAssessor)))
          return error('Välj en ansvarig från listan.', 400);
        if (log.part === 'simulator') {
          const group = template.find(g => g.id === log.scenarioId && g.part === 'simulator');
          if (!group || group.title !== log.scenarioTitle) return error('Välj ett aktuellt scenario.', 400);
        } else if (log.scenarioId || log.scenarioTitle) return error('Operativt genomförande ska ha sträcka.', 400);
      }
      const clean: ExamData = {
          outcome: data.outcome,
          comment: data.comment || '',
          examResults: normalizeExamResults(data.examResults),
          session: { ...data.session },
          logs: data.logs.map(l => ({ ...l })),
          answers: Object.fromEntries(
            Object.entries(data.answers).map(([id, a]) => [
              id,
              { level: a.level, comment: a.comment, checked: a.checked },
            ]),
          ),
        },
        savedData = isDraft ? old?.savedData || null : { ...clean, template },
        now = Date.now();
      await c
        .prepare(
          'INSERT INTO student_examinations(student_id,data,saved_data,is_draft,revision,updated_at,updated_by) VALUES(?,?::jsonb,?::jsonb,?,?,?,?) ON CONFLICT(student_id) DO UPDATE SET data=EXCLUDED.data,saved_data=EXCLUDED.saved_data,is_draft=EXCLUDED.is_draft,revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by',
        )
        .bind(
          studentId,
          JSON.stringify(clean),
          savedData ? JSON.stringify(savedData) : null,
          isDraft,
          revision + 1,
          now,
          u.email,
        )
        .run();
      return Response.json({
        data: clean,
        savedData,
        isDraft,
        revision: revision + 1,
        updatedAt: now,
        updatedByName: u.name,
      });
    });
  } catch {
    return error('Kunde inte spara Examen', 503);
  }
}
async function DELETEHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !canEditKP(u.role)) return error('Behörighet saknas', 403);
    const { studentId, revision } = await req.json();
    if (typeof studentId !== 'string' || !Number.isSafeInteger(revision) || revision < 0)
      return error('Ogiltig bedömning', 400);
    return await followupTransaction('exam', 'template', async c => {
      if (
        !(await c.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL FOR UPDATE').bind(studentId).first())
      )
        return error('Eleven finns inte', 404);
      const old = await c
        .prepare('SELECT revision FROM student_examinations WHERE student_id=?')
        .bind(studentId)
        .first<{ revision: number }>();
      if ((old?.revision || 0) !== revision) return error('Examen har ändrats av någon annan. Ladda om sidan.', 409);
      const data = {
        outcome: '',
        answers: {},
        logs: [],
        session: { date: '', route: '', scenarioId: '', assessor: '', coAssessor: '' },
      };
      await c
        .prepare(
          'INSERT INTO student_examinations(student_id,data,saved_data,is_draft,revision,updated_at,updated_by) VALUES(?,?::jsonb,NULL,false,?,?,?) ON CONFLICT(student_id) DO UPDATE SET data=EXCLUDED.data,saved_data=NULL,is_draft=false,revision=EXCLUDED.revision,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by',
        )
        .bind(studentId, JSON.stringify(data), revision + 1, Date.now(), u.email)
        .run();
      return Response.json({ data, savedData: null, isDraft: false, revision: revision + 1 });
    });
  } catch {
    return error('Kunde inte ta bort Examen', 503);
  }
}

async function PATCHHandler(req: Request) {
  try {
    const u = await currentUser();
    if (!u || !canEditKP(u.role)) return error('Behörighet saknas', 403);
    const { studentId, revision, logId } = (await req.json()) as { studentId: string; revision: number; logId: string };
    if (
      typeof studentId !== 'string' ||
      !studentId ||
      typeof logId !== 'string' ||
      !logId ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      return error('Ogiltig genomförandelogg', 400);
    return await followupTransaction('exam', 'template', async c => {
      if (
        !(await c.prepare('SELECT id FROM students WHERE id=? AND moved_at IS NULL FOR UPDATE').bind(studentId).first())
      )
        return error('Eleven finns inte', 404);
      const old = await c
        .prepare(
          'SELECT data,saved_data AS savedData,is_draft AS isDraft,revision FROM student_examinations WHERE student_id=?',
        )
        .bind(studentId)
        .first<ExamRecord>();
      if (!old) return error('Examen finns inte', 404);
      if (old.revision !== revision) return error('Examen har ändrats av någon annan. Ladda om sidan.', 409);
      if (!old.data.logs.some(log => log.id === logId)) return error('Genomförandeloggen finns inte', 404);
      const logs = old.data.logs.filter(log => log.id !== logId),
        data: ExamData = { ...old.data, logs, outcome: logs.length ? old.data.outcome : '' };
      const savedData =
        logs.length && old.savedData
          ? { ...old.savedData, logs: old.savedData.logs.filter(log => log.id !== logId) }
          : null;
      const isDraft = old.isDraft || !logs.length,
        now = Date.now();
      await c
        .prepare(
          'UPDATE student_examinations SET data=?::jsonb,saved_data=?::jsonb,is_draft=?,revision=?,updated_at=?,updated_by=? WHERE student_id=?',
        )
        .bind(
          JSON.stringify(data),
          savedData ? JSON.stringify(savedData) : null,
          isDraft,
          revision + 1,
          now,
          u.email,
          studentId,
        )
        .run();
      return Response.json({ data, savedData, isDraft, revision: revision + 1, updatedAt: now, updatedByName: u.name });
    });
  } catch {
    return error('Kunde inte ta bort genomförandeloggen', 503);
  }
}

const PUTEndpoint = (req: Request) => auditMutation(req, PUTHandler, 'Examen');

const POSTEndpoint = (req: Request) => auditMutation(req, POSTHandler, 'Examen');

const DELETEEndpoint = (req: Request) => auditMutation(req, DELETEHandler, 'Examen');
const PATCHEndpoint = (req: Request) => auditMutation(req, PATCHHandler, 'Examen');

export const GET = secureApi('/api/exam/assessments', GETEndpoint);
export const PUT = secureApi('/api/exam/assessments', PUTEndpoint);
export const POST = secureApi('/api/exam/assessments', POSTEndpoint);
export const DELETE = secureApi('/api/exam/assessments', DELETEEndpoint);
export const PATCH = secureApi('/api/exam/assessments', PATCHEndpoint);
