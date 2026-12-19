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
  if (id === 'server-only') return {};
  if (id === 'next/server') return { after: () => {} };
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
  await engine.query("UPDATE panel_module_access SET restricted=false WHERE kind='planning'");
  const plan = require(root + '/app/api/planning/route.ts');
  async function call(body, query = '?year=2026&operational=1') {
    const r = await plan[body ? 'POST' : 'GET'](
      new Request('https://handledare.netlify.app/api/planning' + query, {
        method: body ? 'POST' : 'GET',
        headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: r.status, ...(await r.json()) };
  }
  let data = await call();
  assert.equal(data.status, 200, JSON.stringify(data));
  assert.equal(data.operational.config, null);
  let cfg = { action: 'operational-settings', config: { tourKeys: ['text:op'], nightPolicy: 'dates' }, revision: 1 };
  assert.equal((await call(cfg)).status, 200);
  assert.equal((await call(cfg)).status, 409);
  token = 'b'.repeat(64);
  assert.equal((await call({ ...cfg, revision: 2 })).status, 403);
  assert.equal((await call(undefined, '?log=1')).status, 403);
  assert.equal((await call()).operational.config.tourKeys[0], 'text:op');
  token = 'c'.repeat(64);
  assert.equal((await call({ ...cfg, revision: 2 })).status, 403);
  token = 'a'.repeat(64);
  await engine.query(
    "INSERT INTO planning_cells(day,column_id,field,value,updated_at,updated_by) VALUES('2025-08-01','person:admin@test','tour','OP',0,'qa')",
  );
  assert.ok((await call()).cells.some(c => c.day === '2025-08-01'));
  assert.equal(
    (await call(undefined, '?year=2026')).cells.some(c => c.day === '2025-08-01'),
    false,
  );
  // Saving an approved examination no longer creates the IU reminder; it is created when the student moves to Personal.
  await engine.query("INSERT INTO students(id,name,created_at,created_by) VALUES('student','Test Elev',0,'qa')");
  const exam = require(root + '/app/api/exam/assessments/route.ts'),
    dataExam = {
      outcome: 'approved',
      comment: '',
      answers: {},
      session: { date: '2026-01-31', route: 'Boden', scenarioId: '', assessor: 'Anna Svensson', coAssessor: '' },
      logs: [
        {
          id: 'log',
          date: '2026-01-31',
          part: 'op',
          route: 'Boden',
          scenarioId: '',
          scenarioTitle: '',
          assessor: 'Anna Svensson',
          coAssessor: '',
        },
      ],
    };
  async function save(revision) {
    const r = await exam.POST(
      new Request('https://handledare.netlify.app/api/exam/assessments', {
        method: 'POST',
        headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ studentId: 'student', revision, data: dataExam }),
      }),
    );
    const v = await r.json();
    assert.equal(r.status, 200, JSON.stringify(v));
    return v;
  }
  await save(0);
  await save(1);
  assert.equal((await engine.query("SELECT count(*) AS n FROM panel_items WHERE id='exam-iu-student'")).rows[0].n, 0);
  await engine.exec(fs.readFileSync(root + '/netlify/database/migrations/0033_operational_passes.sql', 'utf8'));
  assert.equal((await call()).operational.config.tourKeys[0], 'text:op'); // Real role/action protection, width revisions and shared boundary cells.
  let settings = await call(undefined, '?year=2026');
  let rev = settings.settingsRevision;
  let perm = { action: 'editors', emails: ['instructor@test'], suggesterEmails: ['chief@test'], revision: rev };
  assert.equal((await call(perm)).status, 200);
  assert.equal((await call(perm)).status, 409);
  token = 'b'.repeat(64);
  assert.equal((await call()).canEdit, true);
  assert.equal((await call({ action: 'width', columnId: 'task', width: 180, revision: 1 })).status, 200);
  assert.equal((await call({ action: 'width', columnId: 'task', width: 200, revision: 1 })).status, 409);
  assert.equal((await call({ action: 'width', columnId: 'task', width: 900, revision: 2 })).status, 400);
  assert.equal((await call({ action: 'width', columnId: 'ht2025', width: 165, revision: 1 })).status, 200);
  assert.equal((await call({ action: 'column', title: 'Testkolumn' })).status, 200);
  let col = (await call()).columns.find(c => c.title === 'Testkolumn');
  assert.ok(col);
  assert.equal((await call({ action: 'column', id: col.id, title: 'Ändrad', revision: col.revision })).status, 200);
  assert.equal((await call({ action: 'delete-column', id: col.id, revision: col.revision + 1 })).status, 200);
  assert.equal((await call({ ...perm, revision: rev + 1 })).status, 403);
  assert.equal((await call(undefined, '?log=1')).status, 403);
  token = 'c'.repeat(64);
  assert.equal((await call()).canSuggest, true);
  assert.equal((await call()).canEdit, false);
  for (const body of [
    { action: 'cell', day: '2026-10-29', columnId: 'ht2025', field: 'shared', value: 'Otillåten', revision: 0 },
    { action: 'width', columnId: 'task', width: 190, revision: 2 },
    { action: 'column', title: 'Otillåten' },
    { action: 'editors', ...perm },
  ])
    assert.equal((await call(body)).status, 403);
  const proposal = {
    action: 'propose',
    day: '2027-01-01',
    columnId: 'ht2025',
    field: 'shared',
    previousValue: '',
    value: 'Chefens förslag',
    revision: 0,
  };
  assert.equal((await call(proposal)).status, 200);
  const boundary26 = await call(undefined, '?year=2026'),
    boundary27 = await call(undefined, '?year=2027');
  assert.equal(boundary26.suggestions.length, 1);
  assert.equal(boundary27.suggestions[0].id, boundary26.suggestions[0].id);
  assert.equal(
    boundary26.cells.some(c => c.value === 'Chefens förslag'),
    false,
  );
  assert.equal((await call({ action: 'review', id: boundary26.suggestions[0].id, decision: 'approve' })).status, 403);
  token = 'b'.repeat(64);
  assert.equal((await call({ action: 'review', id: boundary26.suggestions[0].id, decision: 'approve' })).status, 200);
  assert.equal(
    (await call(undefined, '?year=2026')).cells.find(c => c.day === '2027-01-01' && c.field === 'shared').value,
    'Chefens förslag',
  );
  assert.equal(
    (await call(undefined, '?year=2027')).cells.find(c => c.day === '2027-01-01' && c.field === 'shared').value,
    'Chefens förslag',
  );
  assert.ok(
    (await call(undefined, '?year=2026&from=2026-12-29&to=2027-12-31')).cells.some(c => c.day === '2027-01-01'),
  );
  token = 'a'.repeat(64);
  rev = (await call()).settingsRevision;
  assert.equal(
    (await call({ action: 'editors', emails: [], suggesterEmails: ['instructor@test'], revision: rev })).status,
    200,
  );
  token = 'c'.repeat(64);
  assert.equal((await call({ ...proposal, day: '2027-01-02' })).status, 403);
  assert.equal((await call()).canSuggest, false);
  token = 'b'.repeat(64);
  assert.equal((await call()).canSuggest, true);
  assert.equal((await call({ ...proposal, day: '2027-01-02', value: 'Instruktörens förslag' })).status, 200);
  assert.equal((await call({ action: 'width', columnId: 'task', width: 200, revision: 2 })).status, 403);
  await engine.query("UPDATE panel_module_access SET restricted=true,user_emails='[]'::jsonb WHERE kind='planning'");
  assert.equal((await call()).status, 403);
  assert.equal((await call({ ...proposal, day: '2027-01-03' })).status, 403);
  token = 'a'.repeat(64);
  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0034_planning_permissions_and_widths.sql', 'utf8'),
  );
  settings = await call();
  assert.equal(settings.taskWidth, 180);
  assert.deepEqual(settings.suggesterEmails, ['instructor@test']);
  assert.equal(
    (
      await call({
        action: 'editors',
        emails: ['chief@test'],
        suggesterEmails: [],
        revision: settings.settingsRevision,
      })
    ).status,
    400,
  );

  // Admin-only persistent monthly overrides, CAS conflicts, zero and restore-to-calculated.
  await engine.query("UPDATE panel_module_access SET restricted=false WHERE kind='planning'");
  const correction = {
    action: 'operational-count',
    columnId: 'person:admin@test',
    month: '2025-12',
    count: 19,
    revision: 0,
  };
  assert.equal((await call(correction)).status, 200);
  assert.equal((await call(correction)).status, 409);
  let override = (await call()).operationalOverrides.find(o => o.month === '2025-12');
  assert.equal(override.count, 19);
  assert.equal(override.revision, 1);
  const { operationalRows } = require(root + '/app/planning-operational-types.ts');
  let stat = operationalRows(await call(), 2026, '2026-10-30').find(r => r.column.id === correction.columnId);
  assert.equal(stat.months[0].total, 20);
  for (const key of ['b', 'c']) {
    token = key.repeat(64);
    assert.equal((await call({ ...correction, revision: 1, count: 25 })).status, 403);
  }
  token = 'a'.repeat(64);
  assert.equal((await call({ ...correction, count: -1, revision: 1 })).status, 400);
  assert.equal((await call({ ...correction, count: 0, revision: 1 })).status, 200);
  assert.equal((await call({ ...correction, count: null, revision: 2 })).status, 200);
  assert.equal((await call()).operationalOverrides.find(o => o.month === '2025-12').count, null);
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM planning_log WHERE action='Antal operativa turer justerat'")).rows[0]
      .n,
    3,
  );
  const assessmentAPI = require(root + '/app/api/assessments/route.ts'),
    commentAPI = require(root + '/app/api/comments/route.ts');
  for (const [api, method, body] of [
    [assessmentAPI, 'PUT', { studentId: 'student', itemId: 3, level: 'Grön' }],
    [commentAPI, 'POST', { studentId: 'student', itemId: 3, body: 'Sparad kommentar med åäö' }],
  ]) {
    const response = await api[method](
      new Request(process.env.APP_ORIGIN + '/api/test', {
        method,
        headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 200, await response.clone().text());
  }
  // Changes are no longer copied into a separate history: the backup holds the current assessment only.
  assert.equal((await engine.query('SELECT count(*) AS n FROM backup_protocol_history')).rows[0].n, 0);
  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0035_operational_overrides_and_sharepoint.sql', 'utf8'),
  );
  assert.equal((await engine.query('SELECT revision FROM planning_operational_overrides LIMIT 1')).rows[0].revision, 3);
  // Representative shared and private panel content, images and an older version.
  const Y = require(root + '/node_modules/yjs'),
    yd = new Y.Doc(),
    para = new Y.XmlElement('paragraph'),
    txt = new Y.XmlText();
  txt.insert(0, 'Åäö – sparat dokument');
  para.insert(0, [txt]);
  yd.getArray('tabs').push([{ id: 'overview', title: 'Översikt' }]);
  yd.getXmlFragment('tab-overview').insert(0, [para]);
  const image = new Y.XmlElement('image');
  image.setAttribute(
    'src',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABQAAAAKCAIAAAA7N+mxAAAAFUlEQVR4nGP8z0A+YKJA76jmEaIZAHjzARO1LQhGAAAAAElFTkSuQmCC',
  );
  yd.getXmlFragment('tab-overview').insert(1, [image]);
  const state = Buffer.from(Y.encodeStateAsUpdate(yd)).toString('base64');
  yd.destroy();
  await engine.query(
    "INSERT INTO panel_notes(id,owner_email,state,updated_at,updated_by) VALUES('shared',NULL,$1,0,'admin@test')",
    [state],
  );
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM information_schema.tables WHERE table_name LIKE 'panel_document%'"))
      .rows[0].n,
    0,
    'document module tables are removed',
  );
  const notes = new Y.Doc(),
    np = new Y.XmlElement('paragraph'),
    nt = new Y.XmlText();
  nt.insert(0, 'Min privata anteckning');
  np.insert(0, [nt]);
  notes.getXmlFragment('notes').insert(0, [np]);
  const ns = Buffer.from(Y.encodeStateAsUpdate(notes)).toString('base64');
  notes.destroy();
  await engine.query(
    "INSERT INTO panel_notes(id,owner_email,state,updated_at,updated_by) VALUES('private','instructor@test',$1,0,'instructor@test')",
    [ns],
  );
  await engine.query(
    "INSERT INTO panel_items(id,kind,owner_email,data,created_at,updated_at,updated_by) VALUES('task','task','instructor@test','{\"title\":\"Privat uppgift\"}'::jsonb,0,0,'instructor@test')",
  );
  await engine.query(
    "INSERT INTO personnel(id,name,created_at,created_by) VALUES('staff','Färdig Person',0,'admin@test')",
  );
  const iu = require(root + '/app/api/personnel/followups/route.ts');
  let ir = await iu.POST(
    new Request(process.env.APP_ORIGIN + '/api/personnel/followups', {
      method: 'POST',
      headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({
        personId: 'staff',
        kind: 'op',
        followupDate: '2026-10-30',
        responsible: 'Anna Svensson',
        detail: 'Boden',
        summary: 'Uppföljning godkänd',
        news: '',
        localResult: '90',
        centralResult: '95',
        outcome: 'approved',
        answers: {},
        draftRevision: 0,
      }),
    }),
  );
  assert.equal(ir.status, 200, await ir.clone().text());
  const { snapshot, buildJobs, enqueueBackup } = require(root + '/lib/backup/queue.ts'),
    { processBackup, validBackupToken } = require(root + '/lib/backup/worker.ts'),
    { SharePoint, safeName } = require(root + '/lib/backup/sharepoint.ts');
  for (const [key, value] of Object.entries({
    GOOGLE_DRIVE_CLIENT_ID: 'test-app',
    GOOGLE_DRIVE_CLIENT_SECRET: 'not-a-real-secret',
    GOOGLE_DRIVE_TOKEN_KEY: 'a'.repeat(64),
    BACKUP_WORKER_TOKEN: 'x'.repeat(40),
  }))
    process.env[key] = value;
  // Personal Microsoft OAuth: consumers + PKCE + session-bound single-use state.
  const od = require(root + '/lib/backup/googledrive.ts'),
    oauthRoute = require(root + '/app/api/admin/backups/googledrive/route.ts'),
    oauthCallback = require(root + '/app/api/admin/backups/googledrive/callback/route.ts');
  const authRequest = () =>
    new Request(process.env.APP_ORIGIN + '/api/admin/backups/googledrive', {
      method: 'POST',
      headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'connect' }),
    });
  for (const key of ['b', 'c']) {
    token = key.repeat(64);
    assert.equal((await oauthRoute.POST(authRequest())).status, 403);
  }
  token = 'a'.repeat(64);
  const authResponse = await oauthRoute.POST(authRequest());
  assert.equal(authResponse.status, 200, await authResponse.clone().text());
  const authURL = new URL((await authResponse.json()).url);
  assert.equal(authURL.href.split('?')[0], 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(authURL.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authURL.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  const oauthOldFetch = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).endsWith('/token')) {
      assert.equal(
        crypto.createHash('sha256').update(init.body.get('code_verifier')).digest('base64url'),
        authURL.searchParams.get('code_challenge'),
      );
      return Response.json({ access_token: 'access-private', refresh_token: 'refresh-private', expires_in: 3600 });
    }
    assert.ok(String(url).includes('/drive/v3/files'));
    return Response.json({
      id: 'test-root',
      mimeType: 'application/vnd.google-apps.folder',
      name: 'TC Boden reservkopior',
      webUrl: 'https://googledrive.live.com/',
      parentReference: { driveId: 'test-drive' },
    });
  };
  const oauthClient = await require(root + '/lib/backup/db.ts')
    .backupPool()
    .connect();
  await assert.rejects(
    () =>
      require(root + '/lib/backup/oauth.ts').finishConnection(
        oauthClient,
        'admin@test',
        'other-session',
        authURL.searchParams.get('state'),
        'test-code',
      ),
    /gått ut/,
  );
  oauthClient.release();
  const callbackURL =
    process.env.APP_ORIGIN +
    '/api/admin/backups/googledrive/callback?state=' +
    authURL.searchParams.get('state') +
    '&code=test-code';
  assert.equal(extraCookies.get('tc_google_oauth'), token);
  assert.equal(cookieOptions.get('tc_google_oauth').sameSite, 'lax');
  assert.equal(cookieOptions.get('tc_google_oauth').path, '/api/admin/backups/googledrive/callback');
  assert.equal(cookieOptions.get('tc_google_oauth').httpOnly, true);
  assert.equal(cookieOptions.get('tc_google_oauth').maxAge, 600);
  const pendingCookie = extraCookies.get('tc_google_oauth'),
    mainToken = token;
  extraCookies.delete('tc_google_oauth');
  assert.equal((await oauthCallback.GET(new Request(callbackURL))).status, 403);
  extraCookies.set('tc_google_oauth', 'b'.repeat(64));
  assert.equal((await oauthCallback.GET(new Request(callbackURL))).status, 403);
  extraCookies.set('tc_google_oauth', 'invalid');
  assert.equal((await oauthCallback.GET(new Request(callbackURL))).status, 403);
  extraCookies.set('tc_google_oauth', pendingCookie);
  token = '';
  // Google's top-level return has only the Lax callback cookie, not tc_session.
  assert.equal((await plan.GET(new Request(process.env.APP_ORIGIN + '/api/planning?year=2026'))).status, 403);
  const callback = await oauthCallback.GET(new Request(callbackURL, { headers: { 'sec-fetch-site': 'cross-site' } }));
  assert.ok(!extraCookies.has('tc_google_oauth'));
  token = mainToken;
  assert.equal(callback.status, 303);
  assert.ok(callback.headers.get('location').endsWith('backupConnection=connected'));
  const rowAuth = (await engine.query('SELECT * FROM googledrive_backup_connection')).rows[0];
  assert.notEqual(rowAuth.refresh_cipher, 'refresh-private');
  assert.equal(od.openToken(rowAuth.refresh_cipher), 'refresh-private');
  assert.equal((await oauthCallback.GET(new Request(callbackURL))).status, 403);
  extraCookies.set('tc_google_oauth', pendingCookie);
  assert.equal(
    (await oauthCallback.GET(new Request(callbackURL))).headers.get('location').endsWith('backupConnection=failed'),
    true,
  );
  global.fetch = oauthOldFetch;
  extraCookies.set('tc_google_oauth', pendingCookie);
  await engine.query("UPDATE sessions SET preview_role='Instruktör' WHERE user_email='admin@test'");
  assert.equal((await oauthRoute.POST(authRequest())).status, 403);
  assert.equal((await oauthCallback.GET(new Request(callbackURL))).status, 403);
  await engine.query("UPDATE sessions SET preview_role=NULL WHERE user_email='admin@test'");
  const tampered = rowAuth.refresh_cipher.split('.');
  tampered[3] = (tampered[3][0] === 'A' ? 'B' : 'A') + tampered[3].slice(1);
  assert.throws(() => od.openToken(tampered.join('.')));
  assert.equal(validBackupToken(null), false);
  assert.equal(validBackupToken('x'.repeat(40)), true);
  assert.equal(validBackupToken('z'.repeat(40)), false);
  assert.equal(safeName('../bad/name'), '.._bad_name');
  const client = {
    query: async (sql, args) => {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }], rowCount: 1 };
      if (sql.includes('pg_advisory_unlock')) return { rows: [], rowCount: 1 };
      const r = await engine.query(sql, args);
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
    },
  };
  const snap = await snapshot(client),
    jobs = buildJobs(snap, '2026-10-30T00:00:00Z');
  assert.equal(jobs.length, new Set(jobs.map(j => j.path)).size);
  assert.ok(jobs.some(j => j.path.includes('Att göra/Privat/')));
  assert.ok(jobs.some(j => j.path.startsWith('Personal/Färdig Person_') && j.kind === 'protocol'));
  assert.ok(jobs.some(j => j.path.startsWith('Elever/Test Elev_') && j.kind === 'protocol'));
  assert.ok(!JSON.stringify(jobs).includes('token_hash'));
  assert.ok(!JSON.stringify(jobs).includes('refresh-private'));
  assert.ok(!JSON.stringify(jobs).includes('verifier_cipher'));
  const backups = require(root + '/app/api/admin/backups/route.ts');
  const req = body =>
    new Request(process.env.APP_ORIGIN + '/api/admin/backups', {
      method: body ? 'POST' : 'GET',
      headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const backupRevision = (await engine.query('SELECT revision FROM sharepoint_backup_settings WHERE id=1')).rows[0]
    .revision;
  for (const key of ['b', 'c']) {
    token = key.repeat(64);
    assert.equal((await backups.GET(req())).status, 403);
    assert.equal(
      (
        await backups.POST(
          req({
            action: 'settings',
            enabled: true,
            restrictedConfirmed: true,
            intervalHours: 24,
            revision: backupRevision,
          }),
        )
      ).status,
      403,
    );
  }
  token = 'a'.repeat(64);
  assert.equal(
    (
      await backups.POST(
        req({
          action: 'settings',
          enabled: true,
          restrictedConfirmed: false,
          intervalHours: 24,
          revision: backupRevision,
        }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await backups.POST(
        req({
          action: 'settings',
          enabled: true,
          restrictedConfirmed: true,
          intervalHours: 24,
          revision: backupRevision,
        }),
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await backups.POST(
        req({
          action: 'settings',
          enabled: true,
          restrictedConfirmed: true,
          intervalHours: 24,
          revision: backupRevision,
        }),
      )
    ).status,
    409,
  );
  const run = await enqueueBackup(client, 'admin@test', true);
  assert.equal(await enqueueBackup(client, 'admin@test', true), run);
  const files = new Map();
  let fail = true;
  const service = {
    async put(parts, bytes, mime) {
      if (fail) {
        fail = false;
        throw Error('Testat nätverksavbrott');
      }
      files.set(parts.join('/'), { bytes, mime });
      return {};
    },
  };
  await processBackup(client, 60000, service);
  assert.notEqual(
    (await engine.query('SELECT state FROM sharepoint_backup_runs WHERE id=$1', [run])).rows[0].state,
    'completed',
  );
  assert.ok(![...files.keys()].some(p => p.endsWith('KLAR.txt')));
  await engine.query('UPDATE sharepoint_backup_jobs SET next_try_at=0');
  await processBackup(client, 60000, service);
  assert.equal(
    (await engine.query('SELECT state FROM sharepoint_backup_runs WHERE id=$1', [run])).rows[0].state,
    'completed',
    JSON.stringify((await engine.query("SELECT error,path FROM sharepoint_backup_jobs WHERE error<>''")).rows),
  );
  assert.ok([...files.keys()].some(p => p.endsWith('KLAR.txt')));
  const ExcelJS = require(root + '/node_modules/exceljs'),
    workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load([...files].find(([p]) => p.endsWith('Planering_2026.xlsx'))[1].bytes);
  assert.equal(workbook.worksheets[0].rowCount, 366);
  assert.ok(workbook.getWorksheet('Operativa pass'));
  assert.ok([...files.values()].some(f => f.bytes.subarray(0, 4).toString() === '%PDF'));
  assert.ok([...files.keys()].some(p => p.endsWith('Anteckningar.docx')));
  assert.ok(![...files.keys()].some(p => p.includes('Instruktörspanel/Dokument/')), 'no document module export');
  const iuPdf = [...files.keys()].find(p =>
    /\/Personal\/Färdig Person_[a-f0-9]{10}\/Operativ\/Färdig Person_Praktisk kontroll_261030\.pdf$/.test(p),
  );
  assert.ok(iuPdf, 'personnel PDF uses the print file name');
  assert.ok(
    ![...files.keys()].some(p =>
      /\/(Personal|Elever)\/.*\/(Operativ|Simulator|KP1|KP2|Examen|Elevbedömning)\/.*\.json$/.test(p),
    ),
    'assessment backups are PDF only',
  );
  assert.ok(![...files.keys()].some(p => p.includes('/Historik/')), 'no file per saved change');
  assert.equal(
    [...files.keys()].filter(p => /\/Elever\/Test Elev_[a-f0-9]{10}\/Elevbedömning\/.*\.pdf$/.test(p)).length,
    1,
    'one current Elevbedömning per student',
  );
  assert.ok(
    [...files.keys()].some(p =>
      /\/Elever\/Test Elev_[a-f0-9]{10}\/Elevbedömning\/Test Elev_Elevbedömning_\d{6}\.pdf$/.test(p),
    ),
  );
  assert.equal(files.get(iuPdf).bytes.subarray(0, 4).toString(), '%PDF');
  assert.equal(await enqueueBackup(client, 'schedule'), null);
  if (process.env.QA_EXPORT_DIR) {
    fs.mkdirSync(process.env.QA_EXPORT_DIR, { recursive: true });
    let n = 0;
    for (const [p, f] of files)
      if (p.endsWith('.pdf') || p.endsWith('.xlsx') || p.endsWith('.docx'))
        fs.writeFileSync(path.join(process.env.QA_EXPORT_DIR, String(n++) + '_' + path.basename(p)), f.bytes);
  }
  // Permanent job failures remain visibly incomplete; an admin can requeue them.
  const { backupDestination } = require(root + '/lib/backup/sharepoint.ts');
  await engine.query(
    "INSERT INTO sharepoint_backup_runs(id,created_at,created_by,folder,destination) VALUES('failed-run',0,'qa','Retry-test',$1::jsonb)",
    [JSON.stringify(await backupDestination())],
  );
  await engine.query(
    "INSERT INTO sharepoint_backup_jobs(id,run_id,path,kind,payload,attempts) VALUES('failed-job','failed-run','Test.json','json','{}',4)",
  );
  await processBackup(client, 10000, {
    put: async () => {
      throw Error('Tillfälligt avbrott');
    },
  });
  assert.equal(
    (await engine.query("SELECT state FROM sharepoint_backup_runs WHERE id='failed-run'")).rows[0].state,
    'failed',
  );
  const beforeFetch = global.fetch;
  global.fetch = async () => new Response(null, { status: 202 });
  assert.equal((await backups.POST(req({ action: 'retry', id: 'failed-run' }))).status, 200);
  global.fetch = beforeFetch;
  await processBackup(client, 10000, service);
  assert.equal(
    (await engine.query("SELECT state FROM sharepoint_backup_runs WHERE id='failed-run'")).rows[0].state,
    'completed',
  );
  // Incremental backups compare only successful exports, keep references to unchanged files.
  const { prepareJobs, destinationKey } = require(root + '/lib/backup/queue.ts');
  const destination = await backupDestination(),
    baseFiles = (await engine.query('SELECT * FROM sharepoint_backup_files')).rows;
  assert.ok(baseFiles.length > 10);
  const planned = await prepareJobs(
    client,
    { folder: 'changed', destination, configuration: { copyMode: 'changed' } },
    buildJobs(await snapshot(client), new Date().toISOString()),
  );
  assert.deepEqual(
    planned.filter(j => j.content_hash).map(j => j.path),
    [],
  );
  const manifest = planned.find(j => j.path === 'Exportinformation.json').payload;
  assert.ok(manifest.unchanged > 10);
  assert.ok(manifest.files.every(f => f.folder !== 'changed' && !f.copied));
  const docKey = baseFiles.find(
      f => f.path.includes('/Anteckningar/Gemensamt/') && f.path.endsWith('/Anteckningar'),
    ).path,
    oldHash = baseFiles.find(f => f.path === docKey).content_hash;
  await engine.query("UPDATE panel_notes SET updated_at=1 WHERE id='shared'");
  await engine.query("UPDATE sharepoint_backup_settings SET copy_mode='changed',enabled=false");
  assert.equal(await enqueueBackup(client, 'scheduler'), null);
  const changedRun = await enqueueBackup(client, 'admin@test', true);
  files.clear();
  let firstFail = true;
  await processBackup(client, 60000, {
    put: async (...args) => {
      if (firstFail) {
        firstFail = false;
        throw Error('Avbrott');
      }
      return service.put(...args);
    },
  });
  assert.equal(
    (
      await engine.query('SELECT content_hash FROM sharepoint_backup_files WHERE destination_key=$1 AND path=$2', [
        destinationKey(destination),
        docKey,
      ])
    ).rows[0].content_hash,
    oldHash,
  );
  await engine.query('UPDATE sharepoint_backup_jobs SET next_try_at=0');
  await processBackup(client, 60000, service);
  const changedPaths = (
    await engine.query("SELECT path FROM sharepoint_backup_jobs WHERE run_id=$1 AND content_hash<>''", [changedRun])
  ).rows.map(r => r.path);
  assert.deepEqual(changedPaths, [docKey]);
  assert.ok([...files.keys()].some(p => p.endsWith('/Anteckningar.pdf')));
  assert.ok(![...files.keys()].some(p => p.endsWith('.xlsx')));
  // Selected folders/files, invalid input, immutable queued settings, manual trigger with automation off.
  let row = (await engine.query('SELECT * FROM sharepoint_backup_settings WHERE id=1')).rows[0];
  const selection = {
    action: 'settings',
    revision: row.revision,
    enabled: false,
    restrictedConfirmed: true,
    copyMode: 'selected',
    selectedPaths: ['Personal'],
    scheduleKind: 'daily',
    sendTime: '09:15',
    intervalHours: 24,
    weekDay: 1,
  };
  assert.equal((await backups.POST(req({ ...selection, selectedPaths: ['Personal/../Elever'] }))).status, 400);
  assert.equal((await backups.POST(req({ ...selection, selectedPaths: [] }))).status, 400);
  assert.equal((await backups.POST(req({ ...selection, sendTime: '25:00' }))).status, 400);
  assert.equal((await backups.POST(req(selection))).status, 200);
  const catalogResponse = await backups.GET(new Request(process.env.APP_ORIGIN + '/api/admin/backups?catalog=1'));
  assert.equal(catalogResponse.status, 200);
  const catalogBody = await catalogResponse.json();
  assert.ok(catalogBody.files.some(f => f.kind === 'document'));
  assert.ok(!JSON.stringify(catalogBody).includes('Min privata anteckning'));
  const forceFetch = global.fetch;
  global.fetch = async url =>
    String(url).includes('/.netlify/functions/')
      ? new Response(null, { status: 202 })
      : String(url).includes('oauth2')
        ? Response.json({ access_token: 'mock', expires_in: 3600 })
        : Response.json({ mimeType: 'application/vnd.google-apps.folder', name: 'Reservkopior' });
  const forced = await backups.POST(req({ action: 'run' }));
  assert.equal(forced.status, 200, await forced.clone().text());
  const selectedRun = (await forced.json()).id;
  global.fetch = forceFetch;
  await engine.query("UPDATE sharepoint_backup_settings SET copy_mode='all'");
  files.clear();
  await processBackup(client, 60000, service);
  const selectedJobs = (
    await engine.query("SELECT path FROM sharepoint_backup_jobs WHERE run_id=$1 AND content_hash<>''", [selectedRun])
  ).rows;
  assert.ok(selectedJobs.length > 0);
  assert.ok(selectedJobs.every(j => j.path.startsWith('Personal/')));
  assert.ok(![...files.keys()].some(p => p.includes('/Elever/')));
  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0036_backup_selection_and_schedule.sql', 'utf8'),
  );
  assert.equal(
    (await engine.query('SELECT send_time FROM sharepoint_backup_settings WHERE id=1')).rows[0].send_time,
    '09:15',
  );
  // Mock Microsoft Graph only: token stays server-side, folder paths escaped, bytes uploaded.
  const oldFetch = global.fetch,
    requests = [];
  global.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).includes('oauth2.googleapis.com'))
      return Response.json({ access_token: 'test-token', refresh_token: 'rotated-refresh', expires_in: 3600 });
    if (String(url).includes('/upload/')) return Response.json({ id: 'file' });
    if (String(url).includes('pageSize')) return Response.json({ files: [] });
    return Response.json({ id: 'root', name: 'Reservkopior', mimeType: 'application/vnd.google-apps.folder' });
  };
  await engine.query('UPDATE googledrive_backup_connection SET expires_at=0');
  const graph = new SharePoint();
  await graph.checkRoot();
  await graph.put(['Daterad mapp', 'Fil åäö.txt'], Buffer.from('test'), 'text/plain');
  assert.equal(requests.filter(r => r.url.includes('oauth2')).length, 1);
  assert.ok(
    requests.some(r => r.init.body && Buffer.isBuffer(r.init.body) && r.init.body.toString().includes('Fil åäö.txt')),
  );
  global.fetch = oldFetch;
  assert.equal(
    od.openToken(
      (await engine.query('SELECT refresh_cipher FROM googledrive_backup_connection')).rows[0].refresh_cipher,
    ),
    'rotated-refresh',
  );
  const oldDestination = await od.backupDestination(),
    pinned = new SharePoint(oldDestination);
  await engine.query("UPDATE googledrive_backup_connection SET connection_id='another-account'");
  await assert.rejects(() => pinned.accessToken(), /kontot har ändrats/);
  await engine.query('UPDATE googledrive_backup_connection SET connection_id=$1', [oldDestination.connectionId]);
  // Revoked consent requests a reconnect; connection secrets never enter API responses or exports.
  await engine.query('UPDATE googledrive_backup_connection SET expires_at=0');
  const invalidFetch = global.fetch;
  global.fetch = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  await assert.rejects(() => new SharePoint().accessToken(), /Anslut Google Drive igen/);
  global.fetch = invalidFetch;
  assert.equal((await od.publicConnection()).needsReconnect, true);
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM site_notifications WHERE id LIKE 'drive-reconnect-%'")).rows[0].n,
    1,
    'lost OAuth creates one admin notification',
  );
  await assert.rejects(() => new SharePoint().accessToken());
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM site_notifications WHERE id LIKE 'drive-reconnect-%'")).rows[0].n,
    1,
    'no duplicate on repeated failure',
  );
  assert.equal(await od.backupDestination(), null);
  const publicJSON = JSON.stringify(await (await backups.GET(req())).json());
  assert.ok(!publicJSON.includes('refresh_cipher') && !publicJSON.includes('rotated-refresh'));
  const disconnect = await oauthRoute.POST(
    new Request(process.env.APP_ORIGIN + '/api/admin/backups/googledrive', {
      method: 'POST',
      headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'disconnect' }),
    }),
  );
  assert.equal(disconnect.status, 200);
  assert.equal((await od.publicConnection()).connected, false);
  assert.equal((await engine.query('SELECT enabled FROM sharepoint_backup_settings')).rows[0].enabled, false);
  console.log(
    'PASS: real APIs/database, admin monthly counts/CAS/zero/reset/year boundary; no per-change history files; restricted backup settings; full snapshot/Word/PDF/Excel; interrupted export resumes; personal OAuth/PKCE/session/replay/preview protection, encrypted tokens, refresh rotation, account pinning, disconnect, Google Drive mocked and worker token checked. No live services called.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
