const fs = require('fs'),
  assert = require('node:assert/strict'),
  Module = require('module'),
  crypto = require('crypto'),
  path = require('path'),
  root = path.resolve(__dirname, '..'),
  ts = require(root + '/node_modules/typescript'),
  { PGlite } = require('@electric-sql/pglite');
let engine,
  token = '';
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } })
      .outputText,
    f,
  );
const extraCookies = new Map(),
  cookieOptions = new Map();
const jar = {
    get: n =>
      n === 'tc_session'
        ? token
          ? { value: token }
          : undefined
        : extraCookies.has(n)
          ? { value: extraCookies.get(n) }
          : undefined,
    set: (n, v, o) => {
      if (n === 'tc_session') token = v;
      else {
        if (o?.maxAge === 0) extraCookies.delete(n);
        else extraCookies.set(n, v);
        cookieOptions.set(n, o);
      }
    },
    delete: n => {
      if (n === 'tc_session') token = '';
      else extraCookies.delete(n);
    },
  },
  orig = Module._load;
Module._load = function (id) {
  if (id === '@netlify/blobs')
    return { getStore: () => ({ getWithMetadata: async () => null, setJSON: async () => ({ modified: true }) }) };
  if (id === 'next/server') return { after: () => {} };
  if (id === 'server-only') return {};
  if (id === 'next/headers') return { cookies: async () => jar, headers: async () => new Headers() };
  if (id === 'pg') {
    const query = async (sql, args) => {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }], rowCount: 1 };
      if (sql.includes('pg_advisory_unlock')) return { rows: [], rowCount: 1 };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
      const r = await engine.query(sql, args);
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
    };
    return {
      __esModule: true,
      default: {
        types: { setTypeParser() {} },
        Pool: class {
          query(...args) {
            return query(...args);
          }
          async connect() {
            return { query, release() {} };
          }
        },
      },
    };
  }
  return orig.apply(this, arguments);
};
process.env.DATABASE_URL = 'postgres://qa';
process.env.NETLIFY = 'true';
process.env.APP_ORIGIN = 'https://handledare.netlify.app';
(async () => {
  engine = new PGlite();
  for (const f of fs.readdirSync(root + '/netlify/database/migrations').sort())
    await engine.exec(
      fs
        .readFileSync(root + '/netlify/database/migrations/' + f, 'utf8')
        .replace(
          "PERFORM pg_advisory_xact_lock(hashtextextended('schedule-membership:'||NEW.user_email,0));",
          'PERFORM 1;',
        ),
    );
  for (const [role, key, email, name] of [
    ['Administratör', 'a', 'admin@test', 'Anna Svensson'],
    ['Instruktör', 'b', 'instructor@test', 'Erik Nilsson'],
    ['Chef', 'c', 'chief@test', 'Chef'],
  ]) {
    token = key.repeat(64);
    await engine.query('INSERT INTO users(email,username,name,role,created_at) VALUES($1,$2,$3,$4,0)', [
      email,
      key,
      name,
      role,
    ]);
    await engine.query('INSERT INTO sessions(token_hash,user_email,expires_at,last_activity_at) VALUES($1,$2,$3,$4)', [
      crypto.createHash('sha256').update(token).digest('hex'),
      email,
      Date.now() + 3600000,
      Date.now(),
    ]);
  }
  token = 'a'.repeat(64);

  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0034_planning_permissions_and_widths.sql', 'utf8'),
  );
  const origin = process.env.APP_ORIGIN,
    admin = require(root + '/app/api/admin/notifications/route.ts'),
    notices = require(root + '/app/api/notifications/route.ts'),
    activity = require(root + '/app/api/admin/activity/route.ts');
  async function call(api, body, query = '', headers = {}) {
    const method = body === undefined ? 'GET' : 'POST',
      r = await api[method](
        new Request(origin + '/api/test' + query, {
          method,
          headers: { origin, 'content-type': 'application/json', ...headers },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
    return { status: r.status, ...(await r.json()) };
  }
  const now = Date.now(),
    payload = {
      action: 'publish',
      title: 'Testnotis',
      body: 'Meddelande åäö',
      roles: ['Instruktör'],
      startsAt: now - 1000,
      expiresAt: now + 3600000,
    };
  for (const key of ['b', 'c']) {
    token = key.repeat(64);
    assert.equal((await call(admin)).status, 403);
    assert.equal((await call(admin, payload)).status, 403);
    assert.equal((await call(activity, { action: 'clear', confirm: true })).status, 403);
  }
  token = 'a'.repeat(64);
  assert.equal((await call(admin, { ...payload, expiresAt: now - 1000 })).status, 400);
  assert.equal((await call(admin, { ...payload, roles: ['Okänd'] })).status, 400);
  assert.equal((await call(admin, { ...payload, roles: ['Instruktör', 'Instruktör'] })).status, 400);
  const made = await call(admin, payload);
  assert.equal(made.status, 200, JSON.stringify(made));
  const id = made.id;
  assert.equal(
    (await call(admin, { ...payload, title: 'Framtida', startsAt: now + 3600000, expiresAt: null })).status,
    200,
  );
  assert.equal(
    (await call(admin, { ...payload, title: 'Utgången', startsAt: now - 7200000, expiresAt: now - 3600000 })).status,
    200,
  );
  assert.equal((await call(admin, { ...payload, title: 'Annan roll', roles: ['Chef'] })).status, 200);
  const listed = await call(admin);
  assert.equal(listed.notices.length, 4);
  assert.equal(listed.notices.find(n => n.id === id).revision, 1);
  token = 'b'.repeat(64);
  let visible = await notices.GET(new Request(origin + '/api/notifications'));
  assert.equal(visible.status, 200);
  let visibleRows = await visible.json();
  assert.deepEqual(
    visibleRows.map(n => n.id),
    [id],
  );
  assert.equal(visibleRows[0].read, false);
  const read = await call(notices, { action: 'read', id });
  assert.equal(read.status, 200, JSON.stringify(read));
  assert.equal((await call(notices, { action: 'read', id })).status, 200);
  assert.equal(
    (await engine.query('SELECT count(*) AS n FROM site_notification_reads WHERE notification_id=$1', [id])).rows[0].n,
    1,
  );
  for (const hidden of listed.notices.filter(n => n.id !== id))
    assert.equal((await call(notices, { action: 'read', id: hidden.id })).status, 404);
  assert.equal((await call(notices, payload)).status, 400);
  token = 'c'.repeat(64);
  assert.equal((await call(notices, { action: 'read', id })).status, 404);
  assert.equal((await call(admin, undefined, '?readers=' + id)).status, 403);
  token = 'a'.repeat(64);
  const readers = await call(admin, undefined, '?readers=' + id);
  assert.equal(readers.status, 200);
  assert.equal(readers.readers.length, 1);
  assert.equal(readers.readers[0].name, 'Erik Nilsson');
  const update = { ...payload, action: 'update', id, revision: 1, expiresAt: now + 7200000 };
  assert.equal((await call(admin, update)).status, 200);
  assert.equal((await call(admin, update)).status, 409);
  assert.equal((await call(admin, undefined, '?readers=' + id)).readers.length, 1);
  assert.equal((await call(admin, { ...update, revision: 2, body: 'Uppdaterad text' })).status, 200);
  assert.equal((await call(admin, undefined, '?readers=' + id)).readers.length, 0);
  assert.equal((await call(admin, { action: 'delete', id, revision: 1 })).status, 409);
  // Preview is read only and cannot inspect admin-only receipts, mutate notices or clear log.
  await engine.query("UPDATE sessions SET preview_role='Instruktör' WHERE user_email='admin@test'");
  assert.equal((await call(admin, undefined, '?readers=' + id)).status, 403);
  assert.equal((await call(admin, payload)).status, 403);
  assert.equal((await call(activity, { action: 'clear', confirm: true })).status, 403);
  await engine.query("UPDATE sessions SET preview_role=NULL WHERE user_email='admin@test'");
  // Preview role above is ignored by currentUser; additionally test actual foreign-origin rejection.
  assert.equal((await call(admin, payload, '', { origin: 'https://attacker.invalid' })).status, 403);
  await engine.query("UPDATE sessions SET preview_role=NULL WHERE user_email='admin@test'");
  // Expired notifications cannot be read, even by a recipient who kept an old page open.
  await engine.query('UPDATE site_notifications SET roles=$2::jsonb,expires_at=$3 WHERE id=$1', [
    id,
    JSON.stringify(['Instruktör']),
    Date.now() - 1,
  ]);
  token = 'b'.repeat(64);
  assert.equal((await call(notices, { action: 'read', id })).status, 404);
  token = 'a'.repeat(64);
  assert.equal((await call(admin, { action: 'delete', id, revision: 3 })).status, 200);
  assert.equal((await call(admin, undefined, '?readers=' + id)).status, 404);
  assert.equal((await call(admin, { action: 'delete', id, revision: 3 })).status, 404);
  const before = (await engine.query('SELECT count(*) AS n FROM activity_log')).rows[0].n;
  assert.ok(before > 0);
  assert.equal((await call(activity, { action: 'clear' })).status, 400);
  assert.equal((await engine.query('SELECT count(*) AS n FROM activity_log')).rows[0].n, before);
  const cleared = await call(activity, { action: 'clear', confirm: true });
  assert.equal(cleared.status, 200, JSON.stringify(cleared));
  assert.equal(cleared.removed, before);
  let logs = (await engine.query('SELECT action FROM activity_log')).rows;
  assert.deepEqual(
    logs.map(l => l.action),
    ['Aktivitetslogg rensad'],
  );
  // Migration rerun preserves existing notices/settings.
  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0040_admin_notices_and_backup_time.sql', 'utf8'),
  );
  assert.equal((await call(admin)).notices.length, 3);
  // Saving chosen backup time round-trips through real API and validates input.
  const backups = require(root + '/app/api/admin/backups/route.ts'),
    settings = (await engine.query('SELECT * FROM sharepoint_backup_settings')).rows[0];
  let saved = await call(backups, {
    action: 'settings',
    enabled: false,
    restrictedConfirmed: true,
    revision: settings.revision,
    copyMode: 'all',
    selectedPaths: [],
    scheduleKind: 'interval',
    intervalHours: 24,
    sendTime: '02:15',
    weekDay: 1,
    scheduleAnchored: true,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved));
  let row = (await engine.query('SELECT * FROM sharepoint_backup_settings')).rows[0];
  assert.equal(row.send_time, '02:15');
  assert.equal(row.schedule_anchored, true);
  assert.equal(
    (
      await call(backups, {
        action: 'settings',
        enabled: false,
        restrictedConfirmed: true,
        revision: row.revision,
        sendTime: '25:00',
      })
    ).status,
    400,
  );
  console.log(
    'PASS v7: actual APIs/Postgres, admin-only notice management/read receipts, role/time filtering, idempotent reads, edit CAS/reset, deletion, preview/origin protection, confirmed log clear and backup time persistence.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
