// Person columns in Planering follow the user account: removed users and other roles are hidden
// from the current year, earlier years and all cells are kept, and the column returns on reactivation.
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
const jar = {
    get: n => (n === 'tc_session' && token ? { value: token } : undefined),
    set: (n, v) => {
      if (n === 'tc_session') token = v;
    },
    delete: () => {
      token = '';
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
      if (sql.includes('pg_advisory')) return { rows: [{ locked: true }], rowCount: 1 };
      const r = await engine.query(sql, args);
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
    };
    return {
      __esModule: true,
      default: {
        types: { setTypeParser() {} },
        Pool: class {
          query(...a) {
            return query(...a);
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
const call = async (mod, method, url, body) => {
  const r = await mod[method](
    new Request(process.env.APP_ORIGIN + url, {
      method,
      headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: r.status, body: await r.json() };
};
const dir = root + '/netlify/database/migrations',
  sql = f =>
    fs
      .readFileSync(dir + '/' + f, 'utf8')
      .replace(
        "PERFORM pg_advisory_xact_lock(hashtextextended('schedule-membership:'||NEW.user_email,0));",
        'PERFORM 1;',
      );
(async () => {
  engine = new PGlite();
  const files = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .sort();
  // A user removed before this fix still has a visible column until 0055 runs.
  for (const f of files.filter(f => f < '0055')) await engine.exec(sql(f));
  await engine.query(
    "INSERT INTO users(email,username,name,role,created_at) VALUES('gammal@local.invalid','gammal','Gammal Instruktör','Instruktör',0)",
  );
  await engine.query("UPDATE users SET disabled_at=1 WHERE email='gammal@local.invalid'");
  assert.equal(
    (await engine.query("SELECT deleted_at FROM planning_columns WHERE user_email='gammal@local.invalid'")).rows[0]
      .deleted_at,
    null,
    'before 0055 the column stays',
  );
  for (const f of files.filter(f => f >= '0055')) await engine.exec(sql(f));
  assert.notEqual(
    (await engine.query("SELECT deleted_at FROM planning_columns WHERE user_email='gammal@local.invalid'")).rows[0]
      .deleted_at,
    null,
    '0055 hides columns of already removed users',
  );
  await engine.exec(sql(files.find(f => f.startsWith('0055')))); // rerunnable
  const year = Number(require(root + '/app/followup-status.ts').stockholmYear());
  for (const [role, key, email, name] of [['Administratör', 'a', 'admin@local.invalid', 'Anna Admin']]) {
    token = key.repeat(64);
    await engine.query('INSERT INTO users(email,username,name,role,created_at) VALUES($1,$2,$3,$4,0)', [
      email,
      key === 'a' ? 'admin' : key,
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
  await engine.query("UPDATE panel_module_access SET restricted=false WHERE kind='planning'");
  const users = require(root + '/app/api/users/route.ts'),
    planning = require(root + '/app/api/planning/route.ts');
  const created = await call(users, 'POST', '/api/users', {
    username: 'erik',
    name: 'Erik Instruktör',
    role: 'Instruktör',
    password: 'Ett-langt-losenord-2026',
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const columnId = 'person:erik@local.invalid',
    columns = async y => (await call(planning, 'GET', '/api/planning?year=' + y)).body.columns.map(c => c.id);
  assert.ok((await columns(year)).includes(columnId), 'new instructor gets a column');
  // Planned cells and an earlier year's layout, to check that nothing is lost.
  await engine.query(
    "INSERT INTO planning_cells(day,column_id,field,value,updated_at,updated_by) VALUES($1,$2,'task','Simulator',0,'qa')",
    [year - 1 + '-11-03', columnId],
  );
  await engine.query(
    'INSERT INTO planning_column_versions SELECT column_id,$1,title,kind,user_email,position,width,width_revision,revision,deleted_at FROM planning_column_versions WHERE column_id=$2 AND from_year=$3',
    [year - 1, columnId, year],
  );
  // Removing the user hides the column from this year on.
  assert.equal((await call(users, 'DELETE', '/api/users', { username: 'erik' })).status, 200);
  assert.ok(!(await columns(year)).includes(columnId), 'removed user is not shown this year');
  assert.ok(!(await columns(year + 1)).includes(columnId), 'nor later years');
  assert.ok((await columns(year - 1)).includes(columnId), 'earlier years still show the column');
  assert.equal(
    (await engine.query('SELECT count(*) AS n FROM planning_cells WHERE column_id=$1', [columnId])).rows[0].n,
    1,
    'cells are kept',
  );
  // Reactivation brings the column back; a role without planning hides it again.
  await engine.query("UPDATE users SET disabled_at=NULL WHERE email='erik@local.invalid'");
  assert.ok((await columns(year)).includes(columnId), 'column returns when the account is active again');
  assert.equal(
    (await call(users, 'PUT', '/api/users', { username: 'erik', name: 'Erik Instruktör', role: 'Handledare' })).status,
    200,
  );
  assert.ok(!(await columns(year)).includes(columnId), 'Handledare has no column');
  assert.equal(
    (await call(users, 'PUT', '/api/users', { username: 'erik', name: 'Erik Nyman', role: 'Instruktör' })).status,
    200,
  );
  const back = (await call(planning, 'GET', '/api/planning?year=' + year)).body.columns.find(c => c.id === columnId);
  assert.equal(back?.title, 'Erik Nyman', 'back as instructor with the new name');
  console.log(
    'PASS planning person columns: removed users hidden by migration 0055 and on removal, earlier years and cells kept, role changes hide/restore, rerunnable.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
