import type { PoolClient } from 'pg';
import { timingSafeEqual } from 'node:crypto';
import { GoogleDrive, backupDestination } from './googledrive';
import { enqueueBackup, prepareBackup, destinationKey } from './queue';
import { pdf, decodeDocument, wordFromState, documentBlocks, planningExcel, readable } from './render';
import { reportPdf } from './report';
export function validBackupToken(value: string | null) {
  const expected = process.env.BACKUP_WORKER_TOKEN || process.env.SHAREPOINT_WORKER_TOKEN || '';
  return (
    expected.length >= 32 &&
    !!value &&
    Buffer.byteLength(value) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
  );
}
export async function launchWorker() {
  const origin = process.env.APP_ORIGIN || process.env.URL || '',
    token = process.env.BACKUP_WORKER_TOKEN || process.env.SHAREPOINT_WORKER_TOKEN || '';
  if (!/^https:\/\/[^/]+\/?$/.test(origin) || token.length < 32)
    throw Error('Konfigurera APP_ORIGIN och BACKUP_WORKER_TOKEN i Netlify.');
  const r = await fetch(origin.replace(/\/$/, '') + '/.netlify/functions/sharepoint-backup-background', {
    method: 'POST',
    headers: { 'x-backup-token': token },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error('Exportarbetaren kunde inte startas (' + r.status + '). Kontrollera Netlify-funktionen.');
}
export async function processBackup(c: PoolClient, budgetMs = 12 * 60 * 1000, service = new GoogleDrive(undefined, c)) {
  if (!(await c.query("SELECT pg_try_advisory_lock(hashtext('tc-boden-sharepoint-worker')) AS locked")).rows[0]?.locked)
    return;
  try {
    const deadline = Date.now() + budgetMs;
    while (Date.now() < deadline) {
      const run = (
        await c.query(
          "SELECT * FROM sharepoint_backup_runs WHERE state IN('preparing','queued','running') ORDER BY created_at LIMIT 1",
        )
      ).rows[0];
      if (!run) return;
      const currentDestination = await backupDestination(c);
      if (
        !currentDestination ||
        JSON.stringify(Object.entries(run.destination).sort()) !==
          JSON.stringify(Object.entries(currentDestination).sort())
      ) {
        await c.query("UPDATE sharepoint_backup_runs SET state='failed',error=$2 WHERE id=$1", [
          run.id,
          !currentDestination
            ? 'Google Drive är inte anslutet eller kräver ny inloggning. Anslut Google Drive igen och starta en ny kopia.'
            : 'Google Drive-målet har ändrats sedan kopian skapades. Starta en ny kopia.',
        ]);
        return;
      }
      if (service instanceof GoogleDrive) service.bindDestination(run.destination);
      if (run.state === 'preparing') {
        try {
          await prepareBackup(c, run.id);
        } catch {
          await c.query("UPDATE sharepoint_backup_runs SET state='failed',error=$2 WHERE id=$1", [
            run.id,
            'Exporten kunde inte förberedas. Kontrollera migrering 0038 och Netlifys funktionslogg.',
          ]);
          return;
        }
      }
      const job = (
        await c.query(
          "UPDATE sharepoint_backup_jobs SET state='running',attempts=attempts+1,lease_until=$2 WHERE id=(SELECT id FROM sharepoint_backup_jobs WHERE run_id=$1 AND (state='queued' OR state='running' AND lease_until<$3) AND next_try_at<=$3 ORDER BY path LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *",
          [run.id, Date.now() + 20 * 60000, Date.now()],
        )
      ).rows[0];
      if (!job) {
        const pending = (
          await c.query("SELECT count(*) AS n FROM sharepoint_backup_jobs WHERE run_id=$1 AND state<>'done'", [run.id])
        ).rows[0];
        if (Number(pending.n)) return;
        await service.put(
          [run.folder, 'KLAR.txt'],
          Buffer.from(
            'TC Boden – slutförd reservexport\nKopieringsläge: ' +
              (run.configuration?.copyMode || 'all') +
              '\nSe Exportinformation.json för kopierade filer och referenser till oförändrade filer.\nSkapad: ' +
              new Date(Number(run.created_at)).toISOString() +
              '\nSlutförd: ' +
              new Date().toISOString() +
              '\nSe Filöversikt.txt för alla filer och vilka daterade mappar de ligger i.\n',
            'utf8',
          ),
          'text/plain',
        );
        await c.query('BEGIN');
        try {
          await c.query(
            "INSERT INTO sharepoint_backup_files(destination_key,path,content_hash,kind,run_id,folder) SELECT $1,path,content_hash,kind,$2,$3 FROM sharepoint_backup_jobs WHERE run_id=$2 AND content_hash<>'' AND state='done' ON CONFLICT(destination_key,path) DO UPDATE SET content_hash=EXCLUDED.content_hash,kind=EXCLUDED.kind,run_id=EXCLUDED.run_id,folder=EXCLUDED.folder",
            [destinationKey(run.destination), run.id, run.folder],
          );
          await c.query("UPDATE sharepoint_backup_runs SET state='completed',completed_at=$2,error='' WHERE id=$1", [
            run.id,
            Date.now(),
          ]);
          await c.query('UPDATE sharepoint_backup_settings SET last_completed_at=$1 WHERE id=1', [Date.now()]);
          await c.query('COMMIT');
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        }
        return;
      }
      await c.query("UPDATE sharepoint_backup_runs SET state='running' WHERE id=$1", [run.id]);
      try {
        const parts = [run.folder, ...job.path.split('/')],
          p = job.payload;
        const put = (suffix: string, bytes: Uint8Array, mime: string) =>
          service.put([...parts.slice(0, -1), parts.at(-1)! + suffix], bytes, mime);
        if (job.kind === 'json') await put('', Buffer.from(JSON.stringify(p, null, 2), 'utf8'), 'application/json');
        if (job.kind === 'text') await put('', Buffer.from(readable(p), 'utf8'), 'text/plain');
        if (job.kind === 'planning')
          await put(
            '',
            await planningExcel(p.data, p.year),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          );
        if (job.kind === 'document') {
          const state = p.state || p.data?.state;
          if (typeof state !== 'string' || !state) throw Error('Dokumentets sparade innehåll saknas.');
          await put('.json', Buffer.from(JSON.stringify(p, null, 2), 'utf8'), 'application/json');
          await put(
            '.docx',
            await wordFromState(state),
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          );
          await put(
            '.pdf',
            await pdf('', documentBlocks(state), decodeDocument(state).meta.pageSettings),
            'application/pdf',
          );
        }
        if (job.kind === 'protocol')
          await put('.pdf', await reportPdf({ ...p, printedAt: Date.now() }), 'application/pdf');
        await c.query("UPDATE sharepoint_backup_jobs SET state='done',error='',lease_until=0 WHERE id=$1", [job.id]);
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Exporten misslyckades.';
        const failed = job.attempts >= 5 || !(await backupDestination(c));
        await c.query('UPDATE sharepoint_backup_jobs SET state=$2,error=$3,next_try_at=$4,lease_until=0 WHERE id=$1', [
          job.id,
          failed ? 'failed' : 'queued',
          message,
          Date.now() + Math.min(60, 2 ** job.attempts) * 60000,
        ]);
        await c.query('UPDATE sharepoint_backup_runs SET state=$2,error=$3 WHERE id=$1', [
          run.id,
          failed ? 'failed' : 'running',
          message,
        ]);
        return;
      }
    }
  } finally {
    await c.query("SELECT pg_advisory_unlock(hashtext('tc-boden-sharepoint-worker'))");
  }
}
export async function scheduleBackup(c: PoolClient) {
  const id = await enqueueBackup(c, 'Automatisk export');
  if (id) await launchWorker();
}
