const fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict'),
  ts = require('typescript');
const Module = require('module'),
  orig = Module._load;
Module._load = function (id) {
  if (id === 'server-only') return {};
  return orig.apply(this, arguments);
};
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { target: 9, module: 1, esModuleInterop: true } })
      .outputText,
    f,
  );
const d = require('../app/grundschema-types.ts'),
  ops = require('../app/planning-operational-types.ts'),
  dates = require('../app/exam-reminder-date.ts'),
  pages = require('../app/document-page-settings.ts');
assert.equal(dates.examReminderDue([{ date: '2026-01-31' }]), '2026-05-31');
assert.equal(dates.examReminderDue([{ date: '2026-10-31' }]), '2027-02-28');
assert.equal(dates.examReminderDue([{ date: '2027-10-31' }]), '2028-02-29');
assert.equal(dates.examReminderDue([{ date: '2026-02-15' }, { date: '2026-01-01' }]), '2026-06-15');
const column = { id: 'p', title: 'Test', kind: 'person', userEmail: 'test' },
  source = {
    columns: [column],
    cells: [],
    periods: [],
    operational: { config: { tourKeys: ['text:op'], nightPolicy: 'dates' }, revision: 1 },
  };
function fill(year, month, n) {
  for (let i = 1; i <= n; i++)
    source.cells.push({
      day: year + '-' + String(month).padStart(2, '0') + '-' + String(i).padStart(2, '0'),
      columnId: 'p',
      field: 'tour',
      value: 'OP',
    });
}
for (const [m, n] of [
  [4, 8],
  [5, 4],
  [6, 5],
  [7, 4],
  [8, 4],
  [9, 5],
  [10, 4],
])
  fill(2026, m, n);
let row = ops.operationalRows(source, 2026, '2026-10-29')[0];
assert.equal(row.total, 30);
assert.equal(row.months[9].missing, 4);
assert.equal(row.months[9].needed, 8);
assert.equal(row.months[9].risk, true);
assert.equal(row.months[8].missed, false);
fill(2026, 10, 0);
row = ops.operationalRows(source, 2026, '2026-11-01')[0];
assert.equal(row.months[9].missed, true);
const crossing = { ...source, cells: [] };
for (let m = 8; m <= 12; m++)
  for (let i = 1; i <= 5; i++)
    crossing.cells.push({
      day: '2025-' + String(m).padStart(2, '0') + '-' + String(i).padStart(2, '0'),
      columnId: 'p',
      field: 'tour',
      value: 'OP',
    });
for (let i = 1; i <= 5; i++) crossing.cells.push({ day: '2026-01-0' + i, columnId: 'p', field: 'tour', value: 'OP' });
assert.equal(ops.operationalRows(crossing, 2026, '2026-02-01')[0].months[0].total, 30);
const nights = {
  ...source,
  cells: ['2026-01-01', '2026-01-02', '2026-01-03'].map(day => ({ day, columnId: 'p', field: 'tour', value: 'Natt' })),
  operational: { config: { tourKeys: ['text:natt'], nightPolicy: 'continuous' }, revision: 1 },
};
assert.equal(ops.operationalRows(nights, 2026, '2026-02-01')[0].months[0].count, 1);
nights.operational.config.nightPolicy = 'dates';
assert.equal(ops.operationalRows(nights, 2026, '2026-02-01')[0].months[0].count, 3);
assert.deepEqual(ops.operationalRows({ ...source, operational: { config: null } }, 2026, '2026-10-29'), []);
for (const paper of ['A2', 'A3', 'A4', 'A5']) {
  const settings = pages.pageSettings({ paper, top: 20, left: 20, right: 20, bottom: 20, guides: true }),
    g = pages.pageGeometry(settings);
  assert.equal(settings.guides, false);
  assert.equal(g.contentWidth, g.width - 40);
  assert.equal(g.contentHeight, g.height - 40);
}
// Copy complete tour metadata without modifying the source list.
const a = d.defaultScheduleConfig(2026),
  b = d.defaultScheduleConfig(2027),
  before = JSON.stringify(a),
  copy = d.copyScheduleTours(a, b);
copy[0].code = 'Ändrad';
assert.equal(JSON.stringify(a), before);
assert.equal(copy[1].color, a.tours[1].color);
assert.deepEqual(copy[1].passes, a.tours[1].passes);
console.log(
  'PASS: operational monthly minima, rolling deficits and risks, year boundary, configurable night policy, no unconfigured guesses, month-clamped exam dates, paper sizes/margins and independent tour copies.',
);
