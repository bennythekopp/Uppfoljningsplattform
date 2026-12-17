// The grundschema placement view shows tours only from the week the schedule's start date falls in.
const fs = require('fs'),
  assert = require('node:assert/strict'),
  path = require('path'),
  ts = require(path.resolve(__dirname, '../node_modules/typescript'));
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText,
    f,
  );
const g = require('../app/grundschema-types.ts');
const config = { ...g.defaultScheduleConfig(2026), startDate: '2026-03-04' }; // onsdag vecka 10
config.pattern = [['A', 'B', 'C', 'D', 'E', 'F', 'G']];
assert.equal(g.scheduleStartWeek(config), '2026-03-02', 'Monday of the start week');
assert.equal(g.placementTour(config, 1, '2026-03-01'), '', 'nothing before the start week');
assert.equal(g.placementTour(config, 1, '2026-01-05'), '', 'nothing earlier in the year');
assert.equal(
  g.placementTour(config, 1, '2026-03-02'),
  g.scheduleTour(config, 1, '2026-03-02'),
  'Monday of the start week is shown',
);
assert.equal(g.placementTour(config, 1, '2026-03-04'), 'A', 'the start date itself');
assert.equal(g.placementTour(config, 1, '2026-12-31'), g.scheduleTour(config, 1, '2026-12-31'), 'later days unchanged');
// A start on a Monday shows from that day; a start in week 1 that begins in December includes those days.
assert.equal(g.scheduleStartWeek({ ...config, startDate: '2026-03-02' }), '2026-03-02');
assert.equal(g.scheduleStartWeek({ ...config, startDate: '2027-01-01' }), '2026-12-28');
assert.notEqual(g.placementTour({ ...config, startDate: '2027-01-01' }, 1, '2026-12-28'), '');
assert.equal(g.placementTour({ ...config, startDate: '2027-01-01' }, 1, '2026-12-27'), '');
console.log(
  'PASS grundschema start week: placements hidden before the start week, shown from its Monday, year boundary.',
);
