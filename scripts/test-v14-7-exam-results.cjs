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
  const values = require(root + '/app/exam-results-values.ts');
  for (const valid of [undefined, {}, { systemH: 0, systemM: 100, local: 92.5 }, { systemH: null }])
    assert.equal(values.validExamResults(valid), true);
  for (const bad of [
    null,
    [],
    { systemH: -1 },
    { systemM: 101 },
    { local: '90' },
    { local: NaN },
    { local: Infinity },
    { extra: 5 },
  ])
    assert.equal(values.validExamResults(bad), false);
  await engine.query("INSERT INTO students(id,name,created_at,created_by) VALUES('student','Test Elev',0,'qa')");
  const api = require(root + '/app/api/exam/assessments/route.ts');
  const base = {
    outcome: '',
    comment: 'Examen',
    answers: {},
    session: { date: '2026-11-02', route: 'Boden', scenarioId: '', assessor: 'Anna Svensson', coAssessor: '' },
    logs: [],
  };
  async function call(method, revision, data) {
    const r = await api[method](
      new Request(process.env.APP_ORIGIN + '/api/exam/assessments?studentId=student', {
        method,
        headers: { origin: process.env.APP_ORIGIN, 'content-type': 'application/json' },
        ...(method === 'GET' ? {} : { body: JSON.stringify({ studentId: 'student', revision, data }) }),
      }),
    );
    return { status: r.status, body: await r.json() };
  }
  let r = await call('PUT', 0, base);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(r.body.data.examResults, { systemH: null, systemM: null, local: null });
  const results = { systemH: 0, systemM: 100, local: 92.5 };
  let data = { ...base, examResults: results };
  r = await call('PUT', 1, data);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(r.body.data.examResults, results);
  r = await call('GET');
  assert.deepEqual(r.body.record.data.examResults, results);
  for (const examResults of [{ systemH: -1 }, { systemM: 101 }, { local: '95' }, { systemH: 90, extra: 100 }])
    assert.equal((await call('PUT', 2, { ...data, examResults })).status, 400);
  assert.equal((await call('PUT', 1, data)).status, 409);
  token = 'c'.repeat(64);
  assert.deepEqual((await call('GET')).body.record.data.examResults, results);
  assert.equal((await call('PUT', 2, data)).status, 403);
  token = 'b'.repeat(64);
  data = {
    ...data,
    outcome: 'approved',
    logs: [
      {
        id: 'log',
        date: '2026-11-02',
        part: 'op',
        route: 'Boden',
        scenarioId: '',
        scenarioTitle: '',
        assessor: 'Erik Nilsson',
        coAssessor: '',
      },
    ],
  };
  r = await call('POST', 2, data);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(r.body.savedData.examResults, results);
  data = { ...data, examResults: { ...results, systemH: null } };
  r = await call('PUT', 3, data);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.examResults.systemH, null);
  assert.equal(r.body.savedData.examResults.systemH, 0);
  const saved = (await engine.query("SELECT saved_data FROM student_examinations WHERE student_id='student'")).rows[0]
    .saved_data;
  assert.equal(saved.examResults.systemH, 0, 'the saved examination keeps the latest saved scores');
  // The print view also renders persisted scores, including zero.
  for (const ext of ['.tsx'])
    require.extensions[ext] = (m, f) =>
      m._compile(
        ts.transpileModule(fs.readFileSync(f, 'utf8'), {
          compilerOptions: { module: 1, target: 9, jsx: 4, esModuleInterop: true },
        }).outputText,
        f,
      );
  const React = require('react'),
    { renderToStaticMarkup } = require('react-dom/server'),
    Print = require(root + '/app/exam-print.tsx').default,
    Card = require(root + '/app/exam-results.tsx').default;
  const html = renderToStaticMarkup(React.createElement(Print, { name: 'Test Elev', protocol: r.body.savedData }));
  for (const text of ['System H', 'System M', 'Lokalt', '0 %', '100 %', '92,5 %']) assert.ok(html.includes(text), text);
  const editable = renderToStaticMarkup(React.createElement(Card, { results, onChange() {} }));
  assert.equal((editable.match(/placeholder="Ange resultat"/g) || []).length, 3);
  const readonly = renderToStaticMarkup(React.createElement(Card, { results, onChange() {}, readOnly: true }));
  assert.ok(!readonly.includes('<input'));
  assert.ok(readonly.includes('0 %'));
  const old = renderToStaticMarkup(
    React.createElement(Print, { name: 'Äldre elev', protocol: { ...base, template: [] } }),
  );
  assert.ok(!old.includes('<h2>Provresultat</h2>'));
  const personnel = fs.readFileSync(root + '/app/personnel.tsx', 'utf8');
  assert.equal((personnel.match(/placeholder="Ange resultat"/g) || []).length, 2);
  console.log(
    'PASS: exam draft/load/save, decimal and zero scores, clearing, legacy records, validation, role protection, revision conflicts, saved snapshots/history, print output and IU placeholders.',
  );
  await engine.close();
})().catch(async e => {
  console.error(e);
  if (engine) await engine.close();
  process.exitCode = 1;
});
