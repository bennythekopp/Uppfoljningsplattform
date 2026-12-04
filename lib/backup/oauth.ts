import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { googleDriveConfig, authority, googleDriveScopes, googleToken, sealToken, openToken } from './googledrive';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export async function startConnection(c: PoolClient, actor: string, session: string) {
  const cfg = googleDriveConfig();
  if (!cfg.configured) throw Error('Google Drive-anslutningen saknar giltiga miljövariabler.');
  const state = randomBytes(32).toString('hex'),
    verifier = randomBytes(32).toString('base64url'),
    previous = (await c.query('SELECT connection_id FROM googledrive_backup_connection WHERE id=1')).rows[0];
  await c.query('DELETE FROM googledrive_backup_oauth WHERE expires_at<$1 OR actor_email=$2 AND session_hash=$3', [
    Date.now(),
    actor,
    hash(session),
  ]);
  await c.query(
    'INSERT INTO googledrive_backup_oauth(state_hash,session_hash,actor_email,verifier_cipher,expected_connection,expires_at) VALUES($1,$2,$3,$4,$5,$6)',
    [hash(state), hash(session), actor, sealToken(verifier), previous?.connection_id || '', Date.now() + 10 * 60000],
  );
  const params = new URLSearchParams({
    client_id: cfg.client,
    response_type: 'code',
    redirect_uri: cfg.redirect,
    scope: googleDriveScopes,
    state,
    code_challenge: hash64(verifier),
    code_challenge_method: 'S256',
    prompt: 'consent select_account',
    access_type: 'offline',
  });
  return authority + '?' + params;
}
const hash64 = (s: string) => createHash('sha256').update(s).digest('base64url');
export async function finishConnection(c: PoolClient, actor: string, session: string, state: string, code: string) {
  if (!/^[a-f0-9]{64}$/.test(state) || !code || code.length > 20000)
    throw Error('Ogiltigt eller utgånget Google-svar.');
  const pending = (
    await c.query(
      'DELETE FROM googledrive_backup_oauth WHERE state_hash=$1 AND session_hash=$2 AND actor_email=$3 AND expires_at>$4 RETURNING *',
      [hash(state), hash(session), actor, Date.now()],
    )
  ).rows[0];
  if (!pending) throw Error('Anslutningsförsöket har gått ut eller redan använts. Börja om.');
  const cfg = googleDriveConfig(),
    token = await googleToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: openToken(pending.verifier_cipher),
      redirect_uri: cfg.redirect,
      scope: googleDriveScopes,
    });
  if (
    !token.ok ||
    typeof token.body.access_token !== 'string' ||
    typeof token.body.refresh_token !== 'string' ||
    !Number.isFinite(Number(token.body.expires_in))
  )
    throw Error('Google-inloggningen kunde inte slutföras. Börja om och godkänn åtkomsten.');
  const rootResponse = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token.body.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'TC Boden säkerhetskopior', mimeType: 'application/vnd.google-apps.folder' }),
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  });
  if (!rootResponse.ok) throw Error('Google Drive-mappen kunde inte skapas.');
  const root = await rootResponse.json();
  if (root.mimeType !== 'application/vnd.google-apps.folder' || typeof root.id !== 'string')
    throw Error('Google returnerade ingen giltig mapp.');
  await c.query('BEGIN');
  try {
    await c.query('SELECT id FROM sharepoint_backup_settings WHERE id=1 FOR UPDATE');
    const current = (await c.query('SELECT connection_id FROM googledrive_backup_connection WHERE id=1 FOR UPDATE'))
      .rows[0];
    if ((current?.connection_id || '') !== pending.expected_connection)
      throw Error('En annan administratör har ändrat anslutningen. Börja om.');
    await c.query(
      'INSERT INTO googledrive_backup_connection(id,connection_id,drive_id,root_id,folder_name,web_url,access_cipher,refresh_cipher,expires_at,connected_at,connected_by) VALUES(1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO UPDATE SET connection_id=EXCLUDED.connection_id,drive_id=EXCLUDED.drive_id,root_id=EXCLUDED.root_id,folder_name=EXCLUDED.folder_name,web_url=EXCLUDED.web_url,access_cipher=EXCLUDED.access_cipher,refresh_cipher=EXCLUDED.refresh_cipher,expires_at=EXCLUDED.expires_at,needs_reconnect=FALSE,connected_at=EXCLUDED.connected_at,connected_by=EXCLUDED.connected_by',
      [
        randomUUID(),
        'my-drive',
        root.id,
        root.name || 'TC Boden reservkopior',
        typeof root.webViewLink === 'string' && root.webViewLink.startsWith('https://') ? root.webViewLink : '',
        sealToken(token.body.access_token),
        sealToken(token.body.refresh_token),
        Date.now() + Number(token.body.expires_in) * 1000,
        Date.now(),
        actor,
      ],
    );
    await c.query(
      "UPDATE sharepoint_backup_runs SET state='failed',error='Google Drive-kontot har anslutits på nytt. Starta en ny kopia.' WHERE state IN('preparing','queued','running')",
    );
    await c.query(
      'UPDATE sharepoint_backup_settings SET enabled=FALSE,restricted_confirmed=FALSE,revision=revision+1 WHERE id=1',
    );
    await c.query(
      "UPDATE site_notifications SET expires_at=$1 WHERE id LIKE 'drive-reconnect-%' AND expires_at IS NULL",
      [Date.now()],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}
export async function disconnectConnection(c: PoolClient) {
  await c.query('BEGIN');
  try {
    await c.query('SELECT id FROM sharepoint_backup_settings WHERE id=1 FOR UPDATE');
    await c.query('DELETE FROM googledrive_backup_connection');
    await c.query('DELETE FROM googledrive_backup_oauth');
    await c.query(
      'UPDATE sharepoint_backup_settings SET enabled=FALSE,restricted_confirmed=FALSE,revision=revision+1 WHERE id=1',
    );
    await c.query(
      "UPDATE sharepoint_backup_runs SET state='failed',error='Google Drive har kopplats från. Exporten stoppades.' WHERE state IN('preparing','queued','running')",
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}
