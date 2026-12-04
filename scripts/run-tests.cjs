// Runs every scripts/test-*.cjs file in order and fails if any of them fails.
const { spawnSync } = require('child_process'),
  fs = require('fs'),
  path = require('path');
const dir = __dirname,
  only = process.argv.slice(2);
const tests = fs
  .readdirSync(dir)
  .filter(f => /^test-.*\.cjs$/.test(f))
  .filter(f => !only.length || only.some(o => f.includes(o)))
  .sort();
const failed = [];
for (const file of tests) {
  const started = Date.now(),
    result = spawnSync(process.execPath, [path.join(dir, file)], {
      cwd: path.join(dir, '..'),
      encoding: 'utf8',
      timeout: 10 * 60 * 1000,
    });
  const ok = result.status === 0,
    seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${ok ? '✓' : '✗'} ${file} (${seconds} s)`);
  if (!ok) {
    failed.push(file);
    console.log(((result.stdout || '') + (result.stderr || '')).split('\n').slice(-40).join('\n'));
  }
}
console.log(`\n${tests.length - failed.length} av ${tests.length} tester godkända.`);
if (failed.length) {
  console.log('Misslyckade: ' + failed.join(', '));
  process.exit(1);
}
