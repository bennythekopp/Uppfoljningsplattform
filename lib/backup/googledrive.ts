import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { backupPool } from './db';
export const googleDriveScopes = 'https://www.googleapis.com/auth/drive.file';
export const authority = 'https://accounts.google.com/o/oauth2/v2/auth';
export function googleDriveConfig() {
  const names = [
    'GOOGLE_DRIVE_CLIENT_ID',
    'GOOGLE_DRIVE_CLIENT_SECRET',
    'GOOGLE_DRIVE_TOKEN_KEY',
    'APP_ORIGIN',
  ] as const;
  const missing = names.filter(n => !process.env[n]);
  const origin = process.env.APP_ORIGIN || '',
    key = process.env.GOOGLE_DRIVE_TOKEN_KEY || '';
  return {
    configured: !missing.length && /^[a-f0-9]{64}$/i.test(key) && /^https:\/\/[^/]+\/?$/.test(origin),
    missing,
    client: process.env.GOOGLE_DRIVE_CLIENT_ID || '',
    secret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || '',
    origin: origin.replace(/\/$/, ''),
    key,
    redirect: origin.replace(/\/$/, '') + '/api/admin/backups/googledrive/callback',
  };
}
function tokenKey() {
  const key = googleDriveConfig().key;
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('Konfigurera GOOGLE_DRIVE_TOKEN_KEY med 64 hextecken.');
  return Buffer.from(key, 'hex');
}
export function sealToken(value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  return [iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]
    .map(b => b.toString('base64url'))
    .join('.');
}
export function openToken(value: string) {
  const [iv, data, final, tag] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.update(Buffer.from(final, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
export async function connection(client?: PoolClient) {
  return (
    (await (client || backupPool()).query('SELECT * FROM googledrive_backup_connection WHERE id=1')).rows[0] || null
  );
}
export function destinationOf(row: any) {
  return row && !row.needs_reconnect
    ? { provider: 'google-drive', connectionId: row.connection_id, drive: row.drive_id, root: row.root_id }
    : null;
}
export async function backupDestination(client?: PoolClient) {
  return destinationOf(await connection(client));
}
export async function publicConnection(client?: PoolClient) {
  const row = await connection(client);
  return row
    ? {
        connected: !row.needs_reconnect,
        needsReconnect: row.needs_reconnect,
        folderName: row.folder_name,
        webUrl: row.web_url,
        connectedAt: Number(row.connected_at),
      }
    : { connected: false, needsReconnect: false };
}
export function safeName(value: string) {
  return (
    value
      .normalize('NFC')
      .replace(/["*:<>?\/\\|\x00-\x1f]/g, '_')
      .replace(/[. ]+$/g, '')
      .trim()
      .slice(0, 100) || 'Namnlöst'
  );
}
export const stableName = (name: string, id: string) =>
  safeName(name).slice(0, 70) + '_' + createHash('sha256').update(id).digest('hex').slice(0, 10);
export async function googleToken(values: Record<string, string>) {
  const c = googleDriveConfig();
  if (!c.configured) throw Error('Google Drive-anslutningen saknar giltiga miljövariabler.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ client_id: c.client, client_secret: c.secret, ...values }),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, body };
}
export class GoogleDrive {
  private folders = new Map<string, string>();
  private destination: ReturnType<typeof destinationOf> = null;
  constructor(
    destination?: ReturnType<typeof destinationOf>,
    private client?: PoolClient,
  ) {
    this.destination = destination || null;
  }
  bindDestination(destination: NonNullable<ReturnType<typeof destinationOf>>) {
    if (
      this.destination &&
      JSON.stringify(Object.entries(destination).sort()) !== JSON.stringify(Object.entries(this.destination).sort())
    )
      throw Error('Google Drive-målet har ändrats.');
    this.destination = destination;
  }
  async accessToken() {
    const c = this.client || (await backupPool().connect());
    try {
      await c.query('BEGIN');
      await c.query("SELECT pg_advisory_xact_lock(hashtext('googledrive-refresh'))");
      let row = (await c.query('SELECT * FROM googledrive_backup_connection WHERE id=1 FOR UPDATE')).rows[0];
      const target = destinationOf(row);
      if (!target) throw Error('Anslut Google Drive igen i administratörsverktygen.');
      if (
        this.destination &&
        JSON.stringify(Object.entries(target).sort()) !== JSON.stringify(Object.entries(this.destination).sort())
      )
        throw Error('Google Drive-kontot har ändrats. Starta en ny kopia.');
      this.destination = target;
      if (Number(row.expires_at) > Date.now() + 60000) {
        const token = openToken(row.access_cipher);
        await c.query('COMMIT');
        return token;
      }
      const result = await googleToken({
        grant_type: 'refresh_token',
        refresh_token: openToken(row.refresh_cipher),
        scope: googleDriveScopes,
      });
      if (!result.ok) {
        if (['invalid_grant', 'interaction_required', 'consent_required'].includes(result.body.error)) {
          await c.query('UPDATE googledrive_backup_connection SET needs_reconnect=TRUE WHERE id=1');
          await c.query(
            'INSERT INTO site_notifications(id,title,body,roles,starts_at,expires_at,created_at,created_by) VALUES($1,$2,$3,$4::jsonb,$5,NULL,$5,$6) ON CONFLICT(id) DO NOTHING',
            [
              'drive-reconnect-' + row.connection_id,
              'Google Drive behöver anslutas igen',
              'Säkerhetskopieringen är pausad. Anslut Google Drive på nytt i administratörsverktygen.',
              JSON.stringify(['Administratör']),
              Date.now(),
              'system',
            ],
          );
          await c.query('COMMIT');
          throw Error('Google-anslutningen har upphört. Anslut Google Drive igen.');
        }
        throw Error('Google kunde inte förnya Google Drive-anslutningen. Försök igen senare.');
      }
      const v = result.body;
      if (typeof v.access_token !== 'string' || !Number.isFinite(Number(v.expires_in)))
        throw Error('Google returnerade ett ogiltigt anslutningssvar.');
      await c.query(
        'UPDATE googledrive_backup_connection SET access_cipher=$1,refresh_cipher=$2,expires_at=$3 WHERE id=1',
        [
          sealToken(v.access_token),
          typeof v.refresh_token === 'string' ? sealToken(v.refresh_token) : row.refresh_cipher,
          Date.now() + Number(v.expires_in) * 1000,
        ],
      );
      await c.query('COMMIT');
      return v.access_token;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      if (!this.client) c.release();
    }
  }
  async request(path: string, init: RequestInit = {}) {
    const token = await this.accessToken(),
      r = await fetch('https://www.googleapis.com' + path, {
        ...init,
        headers: { ...init.headers, Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
      });
    if (!r.ok && r.status !== 404)
      throw Error('Google Drive-anrop misslyckades (' + r.status + '). Testa anslutningen eller anslut igen.');
    return r;
  }
  async checkRoot() {
    const c = await backupDestination(this.client);
    if (!c) throw Error('Anslut Google Drive först.');
    this.bindDestination(c);
    const r = await this.request(
      '/drive/v3/files/' + encodeURIComponent(c.root) + '?fields=id,name,mimeType,trashed,webViewLink',
    );
    if (!r.ok) throw Error('Google Drive-mappen hittades inte. Anslut igen.');
    const v = await r.json();
    if (v.trashed || v.mimeType !== 'application/vnd.google-apps.folder')
      throw Error('Google Drive-målet är inte en tillgänglig mapp.');
    return { name: v.name, webUrl: v.webViewLink };
  }
  async find(parent: string, name: string) {
    const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const q = "'" + esc(parent) + "' in parents and name = '" + esc(name) + "' and trashed = false";
    const r = await this.request(
      '/drive/v3/files?' + new URLSearchParams({ q, fields: 'files(id,name,mimeType)', pageSize: '100' }),
    );
    if (!r.ok) throw Error('Google Drive-mappen kunde inte läsas.');
    return (await r.json()).files?.[0];
  }
  async folder(parts: string[]) {
    if (!this.destination) this.destination = await backupDestination(this.client);
    if (!this.destination) throw Error('Anslut Google Drive först.');
    let parent = this.destination.root,
      key = '';
    for (const segment of parts) {
      const name = safeName(segment);
      key += '/' + name;
      if (this.folders.has(key)) {
        parent = this.folders.get(key)!;
        continue;
      }
      let item = await this.find(parent, name);
      if (!item) {
        const r = await this.request('/drive/v3/files?fields=id,name,mimeType', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, parents: [parent], mimeType: 'application/vnd.google-apps.folder' }),
        });
        if (!r.ok) throw Error('Google Drive-mappen kunde inte skapas.');
        item = await r.json();
      }
      if (item.mimeType !== 'application/vnd.google-apps.folder') throw Error('En fil blockerar backupmappen.');
      parent = item.id;
      this.folders.set(key, parent);
    }
    return parent;
  }
  async put(parts: string[], bytes: Uint8Array, contentType: string) {
    const parent = await this.folder(parts.slice(0, -1)),
      name = safeName(parts.at(-1)!),
      existing = await this.find(parent, name);
    if (existing?.mimeType === 'application/vnd.google-apps.folder') throw Error('En mapp blockerar exportfilen.');
    const boundary = 'tc_' + randomBytes(24).toString('hex');
    const metadata = existing ? { name } : { name, parents: [parent] };
    const body = Buffer.concat([
      Buffer.from(
        '--' +
          boundary +
          '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
          JSON.stringify(metadata) +
          '\r\n--' +
          boundary +
          '\r\nContent-Type: ' +
          contentType +
          '\r\n\r\n',
      ),
      Buffer.from(bytes),
      Buffer.from('\r\n--' + boundary + '--'),
    ]);
    const r = await this.request(
      '/upload/drive/v3/files' +
        (existing ? '/' + encodeURIComponent(existing.id) : '') +
        '?uploadType=multipart&fields=id,name,size',
      {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body: body as unknown as BodyInit,
      },
    );
    if (!r.ok) throw Error('Exportfilen kunde inte sparas i Google Drive.');
    return r.json();
  }
}
