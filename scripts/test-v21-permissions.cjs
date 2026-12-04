const fs = require('fs'),
  assert = require('node:assert/strict'),
  Module = require('module'),
  crypto = require('crypto'),
  path = require('path'),
  root = path.resolve(__dirname, '..'),
  ts = require(root + '/node_modules/typescript'),
  { PGlite } = require('@electric-sql/pglite');
let engine,
  token = '',
  requestHeaders = new Headers();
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
  if (id === 'server-only') return {};
  if (id === 'next/server') return { after: () => {} };
  if (id === 'next/headers') return { cookies: async () => jar, headers: async () => requestHeaders };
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
          async end() {}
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
  const hash = t => crypto.createHash('sha256').update(t).digest('hex'),
    auth = require(root + '/app/auth.ts'),
    planning = require(root + '/app/api/planning/route.ts'),
    settings = require(root + '/app/api/admin/planning-notifications/route.ts'),
    notifications = require(root + '/app/api/notifications/route.ts');
  const salt = '1'.repeat(64),
    password = 'Test-password-2026',
    passwordHash = await auth.passwordHash(password, salt);
  for (const [email, role] of [
    ['admin@test', 'Administratör'],
    ['editor@test', 'Instruktör'],
    ['viewer@test', 'Chef'],
  ]) {
    await engine.query(
      'INSERT INTO users(email,username,name,role,password_hash,password_salt,created_at) VALUES($1,$1,$1,$2,$3,$4,0)',
      [email, role, passwordHash, salt],
    );
    const t = hash(email);
    await engine.query('INSERT INTO sessions(token_hash,user_email,expires_at,last_activity_at) VALUES($1,$2,$3,0)', [
      hash(t),
      email,
      Date.now() + 3600000,
    ]);
  }
  function actor(email) {
    token = hash(email);
  }
  async function call(api, method = 'GET', body, query = '', app = false) {
    requestHeaders = new Headers(app ? { 'x-tc-app': 'planning' } : {});
    const response = await api[method](
      new Request(process.env.APP_ORIGIN + '/api/test' + query, {
        method,
        headers: {
          origin: process.env.APP_ORIGIN,
          ...Object.fromEntries(requestHeaders),
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: response.status, ...(await response.json()) };
  }
  await engine.query("UPDATE panel_module_access SET restricted=false WHERE kind='planning'");
  await engine.query(
    `UPDATE planning_settings SET editor_emails='["admin@test","editor@test"]'::jsonb,suggester_emails='[]'::jsonb`,
  );
  actor('admin@test');
  let rights = await call(planning, 'GET', undefined, '?year=2026');
  let change = await call(planning, 'POST', {
    action: 'editors',
    emails: ['editor@test'],
    suggesterEmails: [],
    revision: rights.settingsRevision,
  });
  assert.equal(change.status, 200);
  rights = await call(planning, 'GET', undefined, '?year=2026');
  assert.equal(rights.canEdit, false);
  assert.equal(rights.canSuggest, false);
  assert.equal((await call(planning, 'POST', { action: 'column', title: 'Forbidden' })).status, 403);
  change = await call(planning, 'POST', {
    action: 'editors',
    emails: ['admin@test', 'editor@test'],
    suggesterEmails: [],
    revision: rights.settingsRevision,
  });
  assert.equal(change.status, 200, 'admin retains permission-management access after removing own editing');
  rights = await call(planning, 'GET', undefined, '?year=2026');
  assert.equal(rights.canEdit, true);
  await engine.exec(fs.readFileSync(root + '/netlify/database/migrations/0050_admin_planning_rights.sql', 'utf8'));
  assert.deepEqual(
    (await engine.query('SELECT editor_emails FROM planning_settings')).rows[0].editor_emails,
    ['admin@test', 'editor@test'],
    'rerun never resets configured rights',
  );
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date()),
    year = Number(day.slice(0, 4));
  actor('admin@test');
  let data = await call(planning, 'GET', undefined, '?year=' + year);
  assert.ok(data.permissionUsers.some(u => u.role === 'Administratör'));
  actor('editor@test');
  let editorData = await call(planning, 'GET', undefined, '?year=' + year);
  assert.equal(editorData.canSuggest, true);
  const column = editorData.columns.find(c => c.userEmail === 'editor@test');
  let result = await call(
    planning,
    'POST',
    { action: 'propose', day, columnId: column.id, field: 'task', previousValue: '', value: 'Appförslag', revision: 0 },
    '',
    true,
  );
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(
    (
      await call(
        planning,
        'POST',
        { action: 'cell', day, columnId: column.id, field: 'task', value: 'Otillåten direktändring', revision: 0 },
        '',
        true,
      )
    ).status,
    403,
  );
  actor('viewer@test');
  assert.equal(
    (
      await call(
        planning,
        'POST',
        { action: 'propose', day, columnId: column.id, field: 'task', previousValue: '', value: 'Nej', revision: 0 },
        '',
        true,
      )
    ).status,
    403,
  );
  actor('admin@test');
  let options = await call(settings);
  assert.equal(
    (await call(settings, 'POST', { ...options, enabled: true, notifyTours: true, notifyTasks: false })).status,
    200,
  );
  result = await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Ingen uppgiftsnotis',
    revision: 0,
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM planning_notifications WHERE kind='schedule'")).rows[0].n,
    0,
  );
  result = await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'tour',
    value: 'Natt',
    revision: 0,
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  let rows = (await engine.query("SELECT * FROM planning_notifications WHERE kind='schedule'")).rows;
  assert.equal(rows.length, 1);
  assert.deepEqual(
    rows[0].payload.changes.map(c => c.field),
    ['tour'],
  );
  options = await call(settings);
  assert.equal(
    (await call(settings, 'POST', { ...options, enabled: true, notifyTours: false, notifyTasks: false })).status,
    400,
  );
  actor('editor@test');
  result = await call(notifications, 'POST', { action: 'read', id: rows[0].id });
  assert.equal(result.status, 200);
  assert.ok(result.expiresAt > Date.now() + 7190000);
  const expiration = result.expiresAt;
  result = await call(notifications, 'POST', { action: 'read', id: rows[0].id });
  assert.equal(result.expiresAt, expiration, 'rereading never extends retention');
  let list = await call(notifications);
  assert.equal(list.status, 200);
  await engine.query('UPDATE planning_notifications SET read_at=$1 WHERE id=$2', [Date.now() - 7200001, rows[0].id]);
  list = await notifications.GET(new Request(process.env.APP_ORIGIN + '/api/notifications'));
  assert.ok(!(await list.json()).some(n => n.id === rows[0].id));
  await engine.query('UPDATE planning_notifications SET read_at=NULL WHERE id=$1', [rows[0].id]);
  list = await notifications.GET(new Request(process.env.APP_ORIGIN + '/api/notifications'));
  assert.ok(
    (await list.json()).some(n => n.id === rows[0].id),
    'unread is retained',
  );
  // Snapshot a column in an older year and check rename/removal/addition in current/future years.
  actor('admin@test');
  await engine.query(
    "INSERT INTO planning_column_versions SELECT id,$1,title,kind,user_email,position,width,width_revision,revision,deleted_at FROM planning_columns WHERE id='other' ON CONFLICT(column_id,from_year) DO UPDATE SET title=EXCLUDED.title",
    [year - 1],
  );
  await engine.query(
    "INSERT INTO planning_cells(day,column_id,field,value,updated_at,updated_by) VALUES($1,'other','shared','Historik',0,'qa')",
    [year - 1 + '-06-01'],
  );
  const oldColumn = (await call(planning, 'GET', undefined, '?year=' + year)).columns.find(c => c.id === 'other');
  assert.equal(
    (await call(planning, 'POST', { action: 'column', id: 'other', title: 'Nytt namn', revision: oldColumn.revision }))
      .status,
    200,
  );
  let old = (await call(planning, 'GET', undefined, '?year=' + (year - 1))).columns.find(c => c.id === 'other');
  assert.equal(old.title, 'ÖVRIGT');
  let current = (await call(planning, 'GET', undefined, '?year=' + year)).columns.find(c => c.id === 'other');
  assert.equal(current.title, 'Nytt namn');
  assert.equal(
    (await call(planning, 'POST', { action: 'delete-column', id: 'other', revision: current.revision })).status,
    200,
  );
  assert.ok((await call(planning, 'GET', undefined, '?year=' + (year - 1))).columns.some(c => c.id === 'other'));
  assert.ok(!(await call(planning, 'GET', undefined, '?year=' + (year + 1))).columns.some(c => c.id === 'other'));
  assert.equal(
    (await call(planning, 'GET', undefined, '?year=' + (year - 1))).cells.find(c => c.columnId === 'other').value,
    'Historik',
  );
  assert.equal((await call(planning, 'POST', { action: 'column', title: 'Ny kolumn' })).status, 200);
  assert.ok(
    !(await call(planning, 'GET', undefined, '?year=' + (year - 1))).columns.some(c => c.title === 'Ny kolumn'),
  );
  await engine.exec(fs.readFileSync(root + '/netlify/database/migrations/0049_planning_column_history.sql', 'utf8'));
  assert.ok(
    !(await call(planning, 'GET', undefined, '?year=' + (year - 1))).columns.some(c => c.title === 'Ny kolumn'),
    'rerun migration never backdates new columns',
  );
  // Retention/column layouts must apply to exports across year boundary.
  const exportsAPI = require(root + '/app/api/planning/export/route.ts');
  requestHeaders = new Headers();
  const exported = await exportsAPI.GET(
    new Request(
      process.env.APP_ORIGIN +
        '/api/planning/export?from=' +
        (year - 1) +
        '-12-31&to=' +
        year +
        '-01-01&scope=all&format=xlsx',
    ),
  );
  assert.equal(exported.status, 200, exported.status === 200 ? '' : await exported.text());
  const workbook = new (require('exceljs').Workbook)();
  await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));
  assert.equal(workbook.worksheets.length, 2);
  assert.ok(workbook.worksheets[0].getRow(1).values.includes('ÖVRIGT'));
  assert.ok(!workbook.worksheets[1].getRow(1).values.includes('ÖVRIGT'));
  // Persist and validate cadence options through the real API.
  process.env.RESEND_API_KEY = 'test-only';
  process.env.PLANNING_MAIL_FROM = 'test@test.se';
  let mail = (await call(planning, 'GET', undefined, '?year=' + year)).mailSettings;
  result = await call(planning, 'POST', {
    action: 'mail-settings',
    ...mail,
    enabled: true,
    recipientUser: 'admin@test',
    recipientEmail: 'qa@example.se',
    cadence: 'weekly',
    weekDay: 3,
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  mail = (await call(planning, 'GET', undefined, '?year=' + year)).mailSettings;
  assert.equal(mail.weekDay, 3);
  result = await call(planning, 'POST', {
    action: 'mail-settings',
    ...mail,
    cadence: 'custom',
    intervalCount: 2,
    intervalUnit: 'weeks',
    startDate: '2026-11-11',
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  const { mailDayDue, nextMailDay } = require(root + '/lib/planning-mail-schedule.ts');
  const rule = { cadence: 'custom', interval_count: 2, interval_unit: 'weeks', start_date: '2026-11-11' };
  assert.equal(mailDayDue(rule, '2026-11-25'), true);
  assert.equal(mailDayDue(rule, '2026-11-18'), false);
  assert.equal(nextMailDay(rule, '2026-11-12'), '2026-11-25');
  assert.equal(mailDayDue({ cadence: 'weekly', week_day: 3 }, '2026-11-11'), true);
  const { nextMailCheck } = require(root + '/lib/scheduler-times.ts');
  assert.equal(
    nextMailCheck({ ...rule, enabled: true, send_time: '07:00' }, Date.parse('2026-11-12T00:00Z')),
    Date.parse('2026-11-25T06:00Z'),
  );
  // Failed authentication includes attempted username but no password, including unknown accounts.
  token = '';
  const login = require(root + '/app/api/login/route.ts');
  result = await call(login, 'POST', { username: 'missing-user', password: 'secret-do-not-log', planningApp: true });
  assert.equal(result.status, 401);
  const logs = (await engine.query("SELECT * FROM activity_log WHERE action='Misslyckad inloggning'")).rows;
  assert.ok(logs.some(l => l.target.includes('Försökt användarnamn: missing-user')));
  assert.ok(!JSON.stringify(logs).includes('secret-do-not-log'));
  const layout = require(root + '/app/planning-column-layout.ts'),
    parsed = layout.parseColumnLayout(JSON.stringify({ order: ['a', 'b'], widths: { 'a:task': 180, 'b:task': 220 } }));
  assert.equal(parsed.widths[layout.taskWidthKey('a')], 180);
  assert.equal(layout.taskWidthKey('a'), layout.taskWidthKey('b'));
  console.log(
    'PASS V20: editor app proposals/access, admin list, field filtering, two-hour first-read expiry, historical columns/rerun, multi-year Excel, weekly/custom cadence and failed-login username privacy.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
