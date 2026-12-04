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
const afterJobs = [];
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
  if (id === 'next/server')
    return {
      after: fn => {
        afterJobs.push(fn);
      },
    };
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
const webpush = require('web-push'),
  deliveries = [];
webpush.sendNotification = async (sub, payload) => {
  deliveries.push({ sub, payload: JSON.parse(payload) });
  return { statusCode: 201 };
};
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
  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0034_planning_permissions_and_widths.sql', 'utf8'),
  );
  const hash = t => crypto.createHash('sha256').update(t).digest('hex'),
    auth = require(root + '/app/auth.ts'),
    planning = require(root + '/app/api/planning/route.ts'),
    settings = require(root + '/app/api/admin/planning-notifications/route.ts'),
    preferences = require(root + '/app/api/notification-preferences/route.ts'),
    notifications = require(root + '/app/api/notifications/route.ts'),
    visibility = require(root + '/app/api/admin/people-visibility/route.ts'),
    me = require(root + '/app/api/me/route.ts'),
    students = require(root + '/app/api/students/route.ts'),
    personnel = require(root + '/app/api/personnel/route.ts'),
    { notificationRange } = require(root + '/app/planning-notification-types.ts'),
    { validPushEndpoint } = require(root + '/lib/planning-push.ts'),
    { drainPlanningPush } = require(root + '/app/planning-push-server.ts');
  const fixed = Date.parse('2026-11-04T23:30:00Z');
  assert.deepEqual(notificationRange('7days', fixed), { start: '2026-11-05', end: '2026-11-12' });
  assert.deepEqual(notificationRange('14days', fixed), { start: '2026-11-05', end: '2026-11-19' });
  assert.deepEqual(notificationRange('week', fixed), { start: '2026-11-02', end: '2026-11-09' });
  assert.deepEqual(notificationRange('month', Date.parse('2026-12-31T23:30:00Z')), {
    start: '2027-01-01',
    end: '2027-02-01',
  });
  const passwords = await auth.passwordHash('Example-Password-2026', '1'.repeat(64));
  for (const [email, role] of [
    ['admin@test', 'Administratör'],
    ['editor@test', 'Instruktör'],
    ['proposer@test', 'Instruktör'],
    ['viewer@test', 'Chef'],
  ]) {
    await engine.query(
      'INSERT INTO users(email,username,name,role,password_hash,password_salt,created_at) VALUES($1,$1,$1,$2,$3,$4,0)',
      [email, role, passwords, '1'.repeat(64)],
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
    const res = await api[method](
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
    for (const job of afterJobs.splice(0)) await job();
    return { status: res.status, ...(await res.json()) };
  }
  await engine.query("UPDATE panel_module_access SET restricted=false WHERE kind='planning'");
  await engine.query(
    `UPDATE planning_settings SET editor_emails='["editor@test","admin@test"]'::jsonb,suggester_emails='["proposer@test"]'::jsonb`,
  );
  actor('admin@test');
  let result = await call(settings);
  assert.equal(result.enabled, false);
  result = await call(settings, 'POST', { enabled: true, horizon: '7days', revision: result.revision });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal((await call(settings, 'POST', { enabled: false, horizon: '7days', revision: 1 })).status, 409);
  actor('editor@test');
  assert.equal((await call(settings)).status, 403);
  assert.equal((await call(visibility)).status, 403);
  actor('admin@test');
  const scopedToken = 'c'.repeat(64);
  await engine.query(
    "INSERT INTO sessions(token_hash,user_email,expires_at,last_activity_at,session_scope) VALUES($1,'admin@test',$2,0,'planning')",
    [hash(scopedToken), Date.now() + 3600000],
  );
  extraCookies.set('tc_planning_session', scopedToken);
  assert.equal((await call(settings, 'GET', undefined, '', true)).status, 403);
  extraCookies.delete('tc_planning_session');
  const day = notificationRange('7days').start,
    end = notificationRange('7days').end,
    year = Number(day.slice(0, 4));
  let data = await call(planning, 'GET', undefined, '?year=' + year),
    column = data.columns.find(c => c.userEmail === 'editor@test');
  actor('proposer@test');
  const proposal = {
    action: 'propose',
    day,
    columnId: column.id,
    field: 'task',
    previousValue: '',
    value: 'Simulator',
    revision: 0,
    color: '#70519e',
    previousColor: '',
    colorRevision: 0,
  };
  result = await call(planning, 'POST', proposal);
  assert.equal(result.status, 200, JSON.stringify(result));
  let rows = (await engine.query('SELECT * FROM planning_notifications')).rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(v => v.user_email).sort(), ['admin@test', 'editor@test']);
  assert.ok(rows.every(v => v.kind === 'proposal'));
  assert.equal((await call(planning, 'POST', proposal)).status, 200);
  assert.equal((await engine.query('SELECT * FROM planning_notifications')).rows.length, 2);
  const id = (await engine.query("SELECT id FROM planning_suggestions WHERE status='pending'")).rows[0].id;
  actor('editor@test');
  result = await call(notifications);
  assert.equal(result.status, 200);
  let unread = await notifications.GET(new Request(process.env.APP_ORIGIN + '/api/notifications'));
  let list = await unread.json();
  assert.equal(list.length, 1);
  const noticeId = list[0].id;
  assert.equal((await call(notifications, 'POST', { action: 'read', id: noticeId })).status, 200);
  actor('viewer@test');
  assert.equal((await call(notifications, 'POST', { action: 'read', id: noticeId })).status, 404);
  actor('editor@test');
  await engine.query(`UPDATE planning_settings SET editor_emails='[]'::jsonb`);
  list = await (await notifications.GET(new Request(process.env.APP_ORIGIN + '/api/notifications'))).json();
  assert.equal(list.length, 0);
  await engine.query(`UPDATE planning_settings SET editor_emails='["editor@test","admin@test"]'::jsonb`);
  actor('admin@test');
  result = await call(planning, 'POST', { action: 'review', id, decision: 'approve' });
  assert.equal(result.status, 200, JSON.stringify(result));
  rows = (await engine.query("SELECT * FROM planning_notifications WHERE kind='schedule'")).rows;
  assert.equal(rows.length, 1, 'atomic approval creates one owner notice, including color');
  assert.equal(rows[0].user_email, 'editor@test');
  assert.ok(
    rows[0].payload.changes.some(
      v => v.field === 'task' && v.after.text === 'Simulator' && v.after.color === '#70519e',
    ),
  );
  assert.equal((await engine.query("SELECT value FROM planning_cells WHERE field='task'")).rows[0].value, 'Simulator');
  // Same-value retry does not duplicate any notification.
  result = await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Simulator',
    revision: 1,
  });
  assert.equal(result.status, 200);
  assert.equal((await engine.query("SELECT * FROM planning_notifications WHERE kind='schedule'")).rows.length, 1);
  // Owner opt-out affects only schema notices in the web channel.
  actor('editor@test');
  assert.equal((await call(preferences, 'POST', { channel: 'web', enabled: false })).status, 200);
  actor('admin@test');
  assert.equal(
    (
      await call(planning, 'POST', {
        action: 'cell',
        day,
        columnId: column.id,
        field: 'task',
        value: 'Utbildning',
        revision: 1,
      })
    ).status,
    200,
  );
  assert.equal((await engine.query("SELECT * FROM planning_notifications WHERE kind='schedule'")).rows.length, 1);
  // VAPID-backed push subscription and delivery (transport mocked; no real send).
  const keys = webpush.generateVAPIDKeys();
  process.env.PLANNING_PUSH_PUBLIC_KEY = keys.publicKey;
  process.env.PLANNING_PUSH_PRIVATE_KEY = keys.privateKey;
  process.env.PLANNING_PUSH_SUBJECT = 'mailto:test@example.com';
  const deviceKey = crypto.createECDH('prime256v1');
  deviceKey.generateKeys();
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/isolated-test',
    keys: {
      p256dh: deviceKey.getPublicKey().toString('base64url'),
      auth: crypto.randomBytes(16).toString('base64url'),
    },
  };
  actor('editor@test');
  assert.equal((await call(preferences, 'POST', { channel: 'push', enabled: true, subscription })).status, 200);
  assert.equal(
    (await call(preferences, 'GET', undefined, '?endpoint=' + encodeURIComponent(subscription.endpoint))).enabled,
    true,
  );
  for (const url of [
    'http://fcm.googleapis.com/x',
    'https://127.0.0.1/x',
    'https://localhost/x',
    'https://example.org/x',
    'https://fcm.googleapis.com.evil.test/x',
    'https://user:pass@fcm.googleapis.com/x',
  ])
    assert.equal(validPushEndpoint(url), false, url);
  assert.equal(
    (
      await call(preferences, 'POST', {
        channel: 'push',
        enabled: true,
        subscription: { ...subscription, endpoint: 'https://127.0.0.1/a' },
      })
    ).status,
    400,
  );
  actor('admin@test');
  result = await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Instruktörsarbete',
    revision: 2,
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].payload.owner, 'editor@test');
  assert.ok(deliveries[0].payload.body.includes('Utbildning → Instruktörsarbete'));
  await drainPlanningPush();
  assert.equal(deliveries.length, 1);
  // Outside the date range / unchanged cell / other owner's web preference do not leak.
  await call(planning, 'POST', {
    action: 'cell',
    day: end,
    columnId: column.id,
    field: 'task',
    value: 'Outside',
    revision: 0,
  });
  assert.equal(deliveries.length, 1);
  actor('editor@test');
  assert.equal(
    (
      await call(preferences, 'POST', {
        channel: 'push',
        enabled: false,
        subscription: { endpoint: subscription.endpoint },
      })
    ).status,
    200,
  );
  actor('admin@test');
  await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Efter av',
    revision: 3,
  });
  assert.equal(deliveries.length, 1);
  // System off affects web and push but not new proposal notifications.
  let settingsValue = await call(settings);
  assert.equal((await call(settings, 'POST', { ...settingsValue, enabled: false })).status, 200);
  const count = (await engine.query('SELECT count(*) AS c FROM planning_notifications')).rows[0].c;
  await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Globalt av',
    revision: 4,
  });
  assert.equal((await engine.query('SELECT count(*) AS c FROM planning_notifications')).rows[0].c, count);
  actor('proposer@test');
  assert.equal(
    (
      await call(planning, 'POST', {
        action: 'propose',
        day,
        columnId: column.id,
        field: 'task',
        previousValue: 'Globalt av',
        value: 'Nytt förslag trots notisreglage av',
        revision: 5,
      })
    ).status,
    200,
  );
  assert.equal(
    (await engine.query("SELECT count(*) AS c FROM planning_notifications WHERE kind='proposal'")).rows[0].c,
    4,
    'proposal notices stay independent of global and personal schedule toggles',
  );
  actor('admin@test');
  // Person visibility is atomic, role-protected and enforced at the data endpoints.
  result = await call(visibility, 'POST', {
    users: [{ email: 'editor@test', students: false, personnel: true, revision: 0 }],
  });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(
    (
      await call(visibility, 'POST', {
        users: [{ email: 'editor@test', students: true, personnel: true, revision: 0 }],
      })
    ).status,
    409,
  );
  actor('editor@test');
  assert.deepEqual((await call(me)).peopleVisibility, { students: false, personnel: true });
  assert.equal((await call(students)).status, 403);
  assert.equal((await call(personnel)).status, 200);
  actor('viewer@test');
  assert.equal((await call(personnel)).status, 403, 'visibility does not grant role access');
  actor('admin@test');
  await engine.query('UPDATE planning_notification_settings SET enabled=true');
  await engine.query('UPDATE planning_push_subscriptions SET enabled=true');
  actor('editor@test');
  await call(preferences, 'POST', { channel: 'web', enabled: true });
  actor('admin@test');
  await engine.query("UPDATE users SET login_blocked_at=1 WHERE email='editor@test'");
  await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Blocked account',
    revision: 5,
  });
  assert.equal(deliveries.length, 1, 'blocked owners receive no push');
  // Retry is retained without duplicate successful deliveries; gone subscriptions are retired.
  await engine.query("UPDATE users SET login_blocked_at=NULL WHERE email='editor@test'");
  await engine.query('UPDATE planning_push_subscriptions SET enabled=true');
  webpush.sendNotification = async () => {
    throw Object.assign(Error('temporary'), { statusCode: 503 });
  };
  actor('admin@test');
  const retryResult = await call(planning, 'POST', {
    action: 'cell',
    day,
    columnId: column.id,
    field: 'task',
    value: 'Retry test',
    revision: 6,
  });
  assert.equal(retryResult.status, 200);
  let pending = (await engine.query('SELECT * FROM planning_push_outbox WHERE sent_at IS NULL')).rows;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].attempts, 1);
  await drainPlanningPush();
  assert.equal(
    (await engine.query('SELECT attempts FROM planning_push_outbox WHERE sent_at IS NULL')).rows[0].attempts,
    1,
    'backoff waits without sending',
  );
  await engine.query('UPDATE planning_push_outbox SET available_at=0 WHERE sent_at IS NULL');
  webpush.sendNotification = async () => {
    throw Object.assign(Error('gone'), { statusCode: 410 });
  };
  await drainPlanningPush();
  assert.equal((await engine.query('SELECT enabled FROM planning_push_subscriptions')).rows[0].enabled, false);
  assert.equal(
    (await engine.query('SELECT count(*) AS c FROM planning_push_outbox WHERE sent_at IS NULL')).rows[0].c,
    0,
  );
  // Changes to an active base schedule also notify the linked owner.
  const grundschema = require(root + '/app/api/grundschema/route.ts'),
    cfg = require(root + '/app/grundschema-types.ts').defaultScheduleConfig(year);
  cfg.startDate = notificationRange('week').start;
  cfg.validUntil = '';
  cfg.tours = [
    {
      id: 'notification-tour',
      code: 'Fm',
      color: '#00ff00',
      meal: false,
      passes: [{ start: '06:30', end: '14:15', type: 'Arbete' }],
    },
  ];
  cfg.pattern = [Array(7).fill('Fm')];
  actor('admin@test');
  const created = await call(grundschema, 'POST', { action: 'create', name: 'Notisprov', config: cfg });
  assert.equal(created.status, 200, JSON.stringify(created));
  assert.equal(
    (
      await call(grundschema, 'POST', {
        action: 'assign',
        id: created.id,
        row: 1,
        userEmail: 'editor@test',
        revision: 1,
      })
    ).status,
    200,
  );
  const previousNotices = (await engine.query("SELECT count(*) AS c FROM planning_notifications WHERE kind='schedule'"))
    .rows[0].c;
  const activated = await call(grundschema, 'POST', { action: 'activate', id: created.id, revision: 2 });
  assert.equal(activated.status, 200, JSON.stringify(activated));
  assert.ok(
    (await engine.query("SELECT count(*) AS c FROM planning_notifications WHERE kind='schedule'")).rows[0].c >
      previousNotices,
    'active base tour change creates owner notifications',
  );
  // Worker handles payload, shared-device identity and safe same-origin clicks.
  const vm = require('vm'),
    worker = require(root + '/app/planering-app/sw.js/route.ts');
  const workerSource = await worker.GET().text();
  new vm.Script(workerSource);
  let handlers = {},
    shown = [],
    opened = [];
  const sw = {
    location: { origin: process.env.APP_ORIGIN },
    addEventListener: (k, f) => (handlers[k] = f),
    registration: { showNotification: async (...v) => shown.push(v) },
    clients: { matchAll: async () => [], openWindow: async url => opened.push(url) },
  };
  vm.runInNewContext(workerSource, {
    self: sw,
    URL,
    Promise,
    caches: {},
    fetch: async () => Response.json({ email: 'editor@test' }),
  });
  let task;
  handlers.push({
    data: {
      json: () => ({
        title: 'Ditt schema har ändrats',
        body: 'Private contents',
        owner: 'editor@test',
        day,
        columnId: column.id,
        tag: 'event-test',
      }),
    },
    waitUntil: p => (task = p),
  });
  await task;
  assert.equal(shown[0][1].body, 'Private contents');
  handlers.push({
    data: {
      json: () => ({ title: 'Ditt schema har ändrats', body: 'Other account', owner: 'other@test', day, tag: 'other' }),
    },
    waitUntil: p => (task = p),
  });
  await task;
  assert.ok(!shown[1][1].body.includes('Other account'));
  handlers.notificationclick({
    notification: { close() {}, data: { url: 'https://evil.example/planering-app' } },
    waitUntil: p => (task = p),
  });
  await task;
  assert.equal(opened.length, 0);
  handlers.notificationclick({
    notification: { close() {}, data: { url: process.env.APP_ORIGIN + '/planering-app?day=' + day } },
    waitUntil: p => (task = p),
  });
  await task;
  assert.equal(opened.length, 1);
  console.log(
    'PASS v16: Sweden date boundaries, permissions, atomic proposal/owner notices, duplicate retry, read ownership, revoked editors, personal web/push, VAPID transport stub, endpoint SSRF rejection, scoped subscription, outbox dedup, global off, date exclusion, blocked users, person visibility/revisions and worker syntax.',
  );
  require.extensions['.mts'] = require.extensions['.ts'];
  delete process.env.NETLIFY;
  const workerFunction = require(root + '/netlify/functions/planning-push.mts');
  await workerFunction.default();
  console.log('PASS: real scheduled push function imports and runs without Next.js server-only modules.');
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
