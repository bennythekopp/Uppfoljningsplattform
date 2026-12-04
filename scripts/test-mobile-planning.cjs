const fs = require('fs'),
  assert = require('node:assert/strict'),
  path = require('path'),
  root = path.resolve(__dirname, '..'),
  ts = require(root + '/node_modules/typescript');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText,
    f,
  );
const { calendarDays, weekStart, shiftMonth, pullDistance, pullThreshold } = require(
  root + '/app/planering-app/calendar.ts',
);
assert.equal(weekStart('2026-11-01'), '2026-10-26');
assert.equal(weekStart('2027-01-01'), '2026-12-28');
assert.equal(weekStart('2026-10-26'), '2026-10-26');
assert.equal(shiftMonth('2026-12-31', 1), '2027-01-01');
assert.equal(shiftMonth('2026-01-31', -1), '2025-12-01');
for (const day of ['2024-02-29', '2026-10-30', '2026-03-29', '2026-12-31']) {
  const days = calendarDays(day);
  assert.equal(days.length, 42);
  assert.equal(new Set(days).size, 42);
  assert.equal(new Date(days[0] + 'T12:00:00Z').getUTCDay(), 1);
  assert.ok(days.includes(day));
  for (let i = 1; i < 42; i++) assert.equal(Date.parse(days[i]) - Date.parse(days[i - 1]), 86400000);
}
assert.ok(calendarDays('2024-02-01').includes('2024-02-29'));
assert.equal(pullDistance(-80), 0);
assert.ok(pullDistance(100) < pullThreshold);
assert.ok(pullDistance(150) >= pullThreshold);
assert.equal(pullDistance(10000), 100);
console.log('PASS mobile calendar: month/year boundaries, leap day, DST, Monday grid and pull thresholds.');
