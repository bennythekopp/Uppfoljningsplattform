const fs = require('fs'),
  assert = require('node:assert/strict'),
  ts = require('typescript');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText,
    f,
  );
const { proposalCellDisplay } = require('../app/planning-proposal-display.ts'),
  { tourStyle, tourValue } = require('../app/grundschema-types.ts'),
  { colorStyle } = require('../app/planning-types.ts');
const s = {
  day: '2026-10-30',
  columnId: 'person',
  field: 'tour',
  previousValue: '8-16.30',
  previousLabel: '8-16.30 · #ffff00',
  proposedValue: 'Fm',
  proposedLabel: 'Fm · #00ff00',
};
let prev = proposalCellDisplay(s, 'previous'),
  next = proposalCellDisplay(s, 'proposed');
assert.equal(prev.value, '8-16.30');
assert.equal(prev.style.backgroundColor, '#ffff00');
assert.equal(next.value, 'Fm');
assert.equal(next.style.backgroundColor, '#00ff00');
assert.equal(
  next.style.color,
  tourStyle({ tours: [{ code: 'Fm', color: '#00ff00', passes: [], meal: false }] }, 'Fm').color,
);
assert.equal(
  proposalCellDisplay({ ...s, previousValue: 'FP', previousLabel: 'FP · #ff0000' }, 'previous').style.backgroundColor,
  '#ff0000',
);
let task = {
  ...s,
  field: 'task',
  previousValue: 'Ins-fortb\nRad 2',
  proposedValue: 'Ins-fortbildning',
  previousLabel: 'Ignored audit label',
  proposedLabel: 'Ignored audit label',
  previousColor: '#70519e',
  proposedColor: '#00ff00',
};
prev = proposalCellDisplay(task, 'previous');
next = proposalCellDisplay(task, 'proposed');
assert.equal(prev.value, task.previousValue);
assert.deepEqual(prev.style, colorStyle('#70519e'));
assert.equal(next.style.backgroundColor, '#00ff00');
assert.equal(
  proposalCellDisplay({ ...task, proposedColor: '' }, 'proposed').style,
  undefined,
  'explicit colour removal is preserved',
);
assert.equal(
  proposalCellDisplay({ ...task, proposedColor: null }, 'proposed').style.backgroundColor,
  '#70519e',
  'null preserves existing colour',
);
assert.equal(
  proposalCellDisplay({ ...task, previousColor: null, proposedColor: null, currentColor: '#ff0000' }, 'previous').style
    .backgroundColor,
  '#ff0000',
  'legacy current colour fallback',
);
const tour = {
  id: 'stable',
  code: 'Natt',
  color: '#315f9a',
  passes: [{ start: '21:00', end: '06:45', type: 'Disptur' }],
  meal: false,
};
next = proposalCellDisplay({ ...s, proposedValue: tourValue(tour), proposedLabel: 'Natt · #315f9a' }, 'proposed');
assert.equal(next.value, 'Natt');
assert.deepEqual(next.style, tourStyle({ tours: [tour] }, tourValue(tour)));
const data = {
  columns: [{ id: 'person', kind: 'person', userEmail: 'x' }],
  periods: [{ startDate: '2026-01-01', config: { tours: [tour] } }],
  cells: [],
};
next = proposalCellDisplay({ ...s, proposedValue: '@tour-id:stable', proposedLabel: 'Natt' }, 'proposed', data);
assert.equal(next.value, 'Natt');
assert.equal(next.style.backgroundColor, '#315f9a');
next = proposalCellDisplay({ ...s, proposedValue: 'FP', proposedLabel: 'FP · #ffffff' }, 'proposed');
assert.equal(next.neutral, 'free');
const literal = 'Note · #ff0000';
assert.equal(proposalCellDisplay({ ...s, field: 'task', proposedValue: literal }, 'proposed').value, literal);
assert.equal(
  proposalCellDisplay({ ...s, proposedValue: literal, proposedLabel: literal }, 'proposed').value,
  literal,
  'free text is never stripped',
);
assert.equal(
  proposalCellDisplay({ ...s, previousColor: '#70519e' }, 'proposed').style.backgroundColor,
  '#70519e',
  'manual colour applies to paired tour',
);
assert.equal(
  proposalCellDisplay(
    { ...s, proposedValue: 'semester', proposedLabel: 'semester · #ff0000', previousColor: '#70519e' },
    'proposed',
  ).style.backgroundColor,
  '#ff0000',
  'Semester clears manual override',
);
assert.equal(proposalCellDisplay({ ...s, field: 'task', proposedValue: '' }, 'proposed').value, '');
assert.equal(
  proposalCellDisplay({ ...s, proposedValue: 'Fm', proposedLabel: 'Fm · #invalid' }, 'proposed').style,
  undefined,
);
console.log(
  'PASS proposal previews: exact tour colour helper, saved labels, stable IDs/snapshots, manual paired colours, task text/newlines, colour removal, neutral dark-mode flags, literal free text, Semester and legacy data.',
);
