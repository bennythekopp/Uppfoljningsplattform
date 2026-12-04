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
  if (id === '@netlify/blobs') return { getStore: () => ({ setJSON: async () => ({ modified: true }) }) };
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

  const api = require(root + '/app/api/planning/route.ts'),
    origin = process.env.APP_ORIGIN;
  async function get(query) {
    const r = await api.GET(new Request(origin + '/api/planning?log=1&' + query));
    return { status: r.status, ...(await r.json()) };
  }
  const stamp = Date.now() - 10000;
  for (let i = 0; i < 37; i++)
    await engine.query(
      'INSERT INTO planning_log(id,occurred_at,actor_email,actor_name,action,day,column_name,field,previous_value,new_value) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        'qa-' + String(i).padStart(3, '0'),
        stamp,
        'admin@test',
        'Anna Svensson',
        'Ruta ändrad',
        '2026-10-31',
        'Testperson',
        'task',
        'Tidigare värde',
        'Nytt värde ' + i + ' ' + (i === 0 ? 'A'.repeat(4000) : ''),
      ],
    );
  let first = await get('page=1&pageSize=5');
  assert.equal(first.status, 200, JSON.stringify(first));
  assert.equal(first.total, 37);
  assert.equal(first.totalPages, 8);
  assert.equal(first.log.length, 5);
  assert.equal(first.log[0].id, 'qa-000');
  assert.ok(first.log[0].newValue.length > 4000); // Full data remains available to details view.
  let ids = [];
  for (let page = 1; page <= 8; page++) {
    const v = await get('page=' + page + '&pageSize=5&snapshot=' + first.snapshot);
    ids.push(...v.log.map(l => l.id));
    assert.equal(v.page, page);
    assert.equal(v.total, 37);
  }
  assert.equal(ids.length, 37);
  assert.equal(new Set(ids).size, 37);
  assert.deepEqual(
    ids,
    Array.from({ length: 37 }, (_, i) => 'qa-' + String(i).padStart(3, '0')),
  );
  // New changes do not shift a view whose cutoff is fixed, including identical timestamps.
  await engine.query('INSERT INTO planning_log(id,occurred_at,actor_email,actor_name,action) VALUES($1,$2,$3,$4,$5)', [
    'new-change',
    first.snapshot,
    'admin@test',
    'Anna Svensson',
    'Ny ändring',
  ]);
  const still = await get('page=2&pageSize=5&snapshot=' + first.snapshot);
  assert.equal(still.total, 37);
  assert.deepEqual(
    still.log.map(l => l.id),
    ids.slice(5, 10),
  );
  assert.equal((await get('page=1&pageSize=5')).total, 38);
  for (const size of [10, 25]) {
    const v = await get('page=1&pageSize=' + size + '&snapshot=' + first.snapshot);
    assert.equal(v.log.length, size);
    assert.equal(v.total, 37);
    assert.equal(v.totalPages, Math.ceil(37 / size));
  }
  const last = await get('page=999&pageSize=5&snapshot=' + first.snapshot);
  assert.equal(last.page, 8);
  assert.equal(last.log.length, 2);
  const back = await get('page=1&pageSize=5&snapshot=' + first.snapshot);
  assert.deepEqual(
    back.log.map(l => l.id),
    ids.slice(0, 5),
  );
  for (const query of [
    'page=0',
    'page=-1',
    'page=1.5',
    'page=no',
    'page=1000001',
    'pageSize=3',
    'pageSize=1000',
    'page=1&snapshot=bad',
    'page=1&snapshot=-1',
    'page=1&snapshot=' + String(Date.now() + 3600000),
  ])
    assert.equal((await get(query)).status, 400, query);
  const legacy = await get('before=' + stamp);
  assert.equal(legacy.status, 200);
  assert.equal(legacy.log.length, 0);
  assert.equal((await get('')).status, 200);
  for (const key of ['b', 'c']) {
    token = key.repeat(64);
    assert.equal((await get('page=1&pageSize=5')).status, 403);
  }
  token = 'a'.repeat(64);
  await engine.query("UPDATE sessions SET preview_role='Instruktör' WHERE user_email='admin@test'");
  assert.equal((await get('page=1&pageSize=5')).status, 403);
  await engine.query("UPDATE sessions SET preview_role=NULL WHERE user_email='admin@test'");
  await engine.exec('DELETE FROM planning_log');
  const empty = await get('page=7&pageSize=5');
  assert.equal(empty.total, 0);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.deepEqual(empty.log, []);
  console.log(
    'PASS v8 planning log API: numbered pages, same-time rows, no omissions/duplicates, stable cutoff, size changes, last-page clamp, empty logs, legacy clients, validation and admin/preview permissions.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
