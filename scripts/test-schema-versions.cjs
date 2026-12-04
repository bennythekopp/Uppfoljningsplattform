const fs = require('fs'),
  assert = require('node:assert/strict'),
  Module = require('module'),
  path = require('path'),
  root = path.resolve(__dirname, '..'),
  ts = require(root + '/node_modules/typescript'),
  { PGlite } = require('@electric-sql/pglite'),
  { execFileSync } = require('child_process');
let engine;
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } })
      .outputText,
    f,
  );
const orig = Module._load;
Module._load = function (id) {
  if (id === 'server-only') return {};
  if (id === 'pg') {
    const query = async (sql, args) => {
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
const dir = root + '/netlify/database/migrations',
  files = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .sort(),
  names = files.map(f => f.slice(0, -4));
const sql = f =>
  fs
    .readFileSync(dir + '/' + f, 'utf8')
    .replace(
      "PERFORM pg_advisory_xact_lock(hashtextextended('schedule-membership:'||NEW.user_email,0));",
      'PERFORM 1;',
    );
(async () => {
  // Names: Netlify sorts migrations as text and requires <number>_<slug> with a lowercase slug.
  for (const name of names) assert.match(name, /^\d{4}_[a-z0-9_-]+$/, name);
  assert.equal(new Set(names.map(n => n.slice(0, 4))).size, names.length, 'migration numbers are unique');
  // The generated list the app compares against is current.
  execFileSync(process.execPath, [root + '/scripts/list-migrations.cjs', '--check']);
  // From 0054 every migration records itself, so Administratörsverktyg can show the version.
  for (const name of names.filter(n => n >= '0054'))
    assert.ok(
      new RegExp(`INSERT INTO tc_schema_versions[\\s\\S]*'${name}'`).test(sql(name + '.sql')),
      name + ' must INSERT INTO tc_schema_versions',
    );
  const { databaseStatus } = require(root + '/app/database-info.ts');
  // Before 0054 the version is unknown and shown as pending.
  engine = new PGlite();
  for (const f of files.filter(f => f < '0054')) await engine.exec(sql(f));
  let status = await databaseStatus();
  assert.equal(status.tracking, false);
  assert.ok(status.pending.includes('0054_schema_versions'));
  await engine.close();
  // All migrations in order give an up-to-date database, and the newer ones can run again.
  engine = new PGlite();
  for (const f of files) await engine.exec(sql(f));
  status = await databaseStatus();
  assert.equal(status.tracking, true);
  assert.deepEqual(status.pending, []);
  assert.equal(status.latestApplied, names.at(-1));
  for (const f of files.filter(f => f >= '0050')) await engine.exec(sql(f));
  assert.deepEqual((await databaseStatus()).pending, []);
  // A migration that is not applied yet is reported as pending.
  await engine.query('DELETE FROM tc_schema_versions WHERE id=$1', [names.at(-1)]);
  assert.deepEqual((await databaseStatus()).pending, [names.at(-1)]);
  console.log(
    `PASS schema versions: ${names.length} migrations named and ordered, generated list current, self-registration from 0054, unknown/pending/up-to-date status, rerunnable from 0050.`,
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
