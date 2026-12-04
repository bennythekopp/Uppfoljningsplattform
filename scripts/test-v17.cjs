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

  await engine.exec(
    fs.readFileSync(root + '/netlify/database/migrations/0034_planning_permissions_and_widths.sql', 'utf8'),
  );
  const hash = t => crypto.createHash('sha256').update(t).digest('hex'),
    auth = require(root + '/app/auth.ts'),
    login = require(root + '/app/api/login/route.ts'),
    session = require(root + '/app/api/session/route.ts'),
    logout = require(root + '/app/api/logout/route.ts'),
    planning = require(root + '/app/api/planning/route.ts'),
    users = require(root + '/app/api/users/route.ts');
  const password = 'Example-Password-2026',
    salt = '1'.repeat(64),
    passwordHash = await auth.passwordHash(password, salt),
    now = Date.now();
  for (const [email, role] of [
    ['admin@test', 'Administratör'],
    ['proposer@test', 'Instruktör'],
    ['editor@test', 'Instruktör'],
  ])
    await engine.query(
      'INSERT INTO users(email,username,name,role,password_hash,password_salt,created_at) VALUES($1,$1,$1,$2,$3,$4,0)',
      [email, role, passwordHash, salt],
    );
  const origin = process.env.APP_ORIGIN;
  async function call(api, method = 'GET', body, query = '', app = false) {
    requestHeaders = new Headers(app ? { 'x-tc-app': 'planning' } : {});
    const headers = {
      origin,
      ...Object.fromEntries(requestHeaders),
      ...(body ? { 'content-type': 'application/json' } : {}),
    };
    const res = await api[method](
      new Request(origin + '/api/test' + query, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }),
    );
    return { status: res.status, ...(await res.json()) };
  }

  token = 'a'.repeat(64);
  await engine.query(
    "INSERT INTO sessions(token_hash,user_email,expires_at,last_activity_at) VALUES($1,'admin@test',$2,$3)",
    [hash(token), now + 3600000, now],
  );
  const preview = require(root + '/app/api/admin/role-preview/route.ts'),
    me = require(root + '/app/api/me/route.ts'),
    access = require(root + '/app/api/module-access/route.ts'),
    notes = require(root + '/app/api/notes/route.ts');
  await engine.query("INSERT INTO people_visibility(user_email,students,personnel) VALUES('editor@test',false,true)");
  await engine.query(
    "INSERT INTO panel_module_access(kind,restricted,user_emails,revision) VALUES('notes',true,'[\"editor@test\"]'::jsonb,1) ON CONFLICT(kind) DO UPDATE SET restricted=true,user_emails=excluded.user_emails",
  );
  let result = await call(preview, 'POST', { userEmail: 'editor@test' });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(result.email, 'editor@test');
  assert.equal(result.accountEmail, 'admin@test');
  assert.equal(result.previewRole, 'Instruktör');
  assert.deepEqual(result.peopleVisibility, { students: false, personnel: true });
  // Preview reads the selected account's private note, never the administrator's.
  const Y = require('yjs');
  for (const email of ['admin@test', 'editor@test']) {
    const doc = new Y.Doc();
    doc.getText('test').insert(0, email);
    await engine.query('INSERT INTO panel_notes(id,owner_email,state,updated_at,updated_by) VALUES($1,$2,$3,0,$2)', [
      'private:' + email,
      email,
      Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'),
    ]);
    doc.destroy();
  }
  result = await call(notes, 'GET', undefined, '?scope=private');
  assert.equal(result.status, 200);
  const noteDoc = new Y.Doc();
  Y.applyUpdate(noteDoc, Buffer.from(result.state, 'base64'));
  assert.equal(noteDoc.getText('test').toString(), 'editor@test');
  noteDoc.destroy();
  assert.equal((await auth.currentAccount()).email, 'admin@test');
  assert.equal((await auth.currentUser()).email, 'editor@test');
  assert.equal((await call(users)).status, 403);
  assert.equal((await call(require(root + '/app/api/students/route.ts'))).status, 403);
  result = await call(access);
  assert.ok(result.allowed.includes('notes'));
  assert.ok(!result.allowed.includes('planning'), 'target does not inherit admin module bypass');
  // Writes are blocked regardless of target role, including an administrator target.
  assert.equal((await call(notes, 'PUT', { scope: 'private', update: 'ignored' })).status, 403);
  assert.equal((await call(preview, 'POST', { userEmail: 'proposer@test' })).status, 200);
  assert.equal((await call(access)).allowed.includes('notes'), false, 'same-role users have distinct access');
  assert.equal((await call(preview, 'POST', { userEmail: 'admin@test' })).status, 200);
  assert.equal((await auth.currentUser()).previewRole, 'Administratör');
  assert.equal((await call(users, 'POST', { username: 'should-not-exist' })).status, 403);
  assert.equal((await call(preview, 'POST', { userEmail: null })).status, 200);
  assert.equal((await auth.currentUser()).previewRole, null);
  assert.equal((await call(users)).status, 200);
  assert.equal((await call(preview, 'POST', { userEmail: 'absent@test' })).status, 404);
  assert.equal((await auth.currentUser()).previewRole, null);
  assert.equal((await call(preview, 'POST', { userEmail: 42 })).status, 400);
  await call(preview, 'POST', { userEmail: 'editor@test' });
  await engine.query("UPDATE users SET role='Chef' WHERE email='editor@test'");
  assert.equal((await auth.currentUser()).role, 'Chef', 'target role changes are applied per request');
  await engine.query("UPDATE users SET login_blocked_at=1 WHERE email='editor@test'");
  assert.equal(await auth.currentUser(), null, 'unavailable preview target fails closed');
  assert.equal(
    (await call(preview, 'POST', { userEmail: null })).status,
    200,
    'actual administrator can always leave preview',
  );
  assert.equal((await call(preview, 'POST', { userEmail: 'editor@test' })).status, 404);
  assert.equal((await engine.query("SELECT count(*) AS n FROM users WHERE username='should-not-exist'")).rows[0].n, 0);
  const events = (await engine.query("SELECT actor_email,target FROM activity_log WHERE area='Förhandsvisning'")).rows;
  assert.ok(events.length >= 5);
  assert.ok(events.every(e => e.actor_email === 'admin@test'));
  token = 'b'.repeat(64);
  await engine.query(
    "INSERT INTO sessions(token_hash,user_email,expires_at,last_activity_at) VALUES($1,'proposer@test',$2,$3)",
    [hash(token), now + 3600000, now],
  );
  assert.equal((await call(preview, 'POST', { userEmail: 'admin@test' })).status, 403);
  const menu = require(root + '/app/panel-types.ts').panelViews;
  assert.deepEqual(
    menu.map(m => m.label),
    ['Översikt', 'Planering', 'Anslagstavla', 'Anteckningar', 'Att göra', 'Grundschema', 'Introduktion', 'Påminnelser'],
  );
  console.log(
    'PASS v17: target identity and per-user visibility, same-role differences, live role changes, read-only including admin target, invalid/blocked targets, safe exit, actual actor audit and Swedish sidebar order.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
