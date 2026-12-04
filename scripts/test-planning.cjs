/* Deterministic checks for dates, dated base tours and autosave race handling. */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  ts = require('typescript');
const cache = new Map();
function load(name) {
  const file = path.resolve(__dirname, '../app', name + '.ts');
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  cache.set(file, module.exports);
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('module', 'exports', 'require', js)(module, module.exports, p =>
    p === './panel-types' ? {} : load(p.replace('./', '')),
  );
  return module.exports;
}
const dates = load('grundschema-types'),
  planning = load('planning-types'),
  client = load('planning-client');
(async () => {
  assert.equal(dates.isoWeek('2027-01-01'), 53);
  assert.equal(dates.isoWeek('2027-01-04'), 1);
  assert.equal(dates.isoWeek('2027-01-11'), 2);
  assert.equal(dates.isoWeek('2028-01-03'), 1);
  assert.equal(dates.yearDays(2028).length, 366);
  assert.equal(dates.addDays('2028-02-28', 1), '2028-02-29');
  const groups = [
    { id: 'active', active: true, visible: true },
    { id: 'proposal1', active: false, visible: true },
    { id: 'hidden', active: false, visible: false },
    { id: 'proposal2', active: false, visible: true },
  ];
  assert.deepEqual(
    dates.scheduleGroupsForView(groups, 'current').map(g => g.id),
    ['active'],
  );
  assert.deepEqual(
    dates.scheduleGroupsForView(groups, 'proposals').map(g => g.id),
    ['proposal1', 'proposal2'],
  );
  const config = dates.defaultScheduleConfig(2026);
  config.startDate = '2026-01-05';
  const old = {
      id: 'old',
      groupId: 'g1',
      name: 'Old',
      startDate: '2026-01-01',
      config: { ...config, pattern: [Array(7).fill('INS')] },
      assignments: [{ userEmail: 'test', row: 1 }],
    },
    next = { ...old, id: 'new', startDate: '2026-10-26', config: { ...config, pattern: [Array(7).fill('FP')] } };
  const column = { id: 'test', title: 'Test', userEmail: 'test', kind: 'person', position: 1, revision: 1 };
  assert.equal(planning.baseTour([old, next], column, '2026-10-25'), 'INS');
  assert.equal(planning.baseTour([old, next], column, '2026-10-26'), 'FP');
  assert.deepEqual(planning.nightFlags('8230', old), { starts: true, ends: false });
  assert.deepEqual(planning.nightFlags('8231', old), { starts: true, ends: true });
  assert.deepEqual(planning.nightFlags('8232', old), { starts: false, ends: true });
  assert.equal(planning.nightFlags('INS', old).starts, false);
  const nights = planning.nightSegments(
    ['2026-10-23', '2026-10-24', '2026-10-25'],
    d => (d < '2026-10-25' && d >= '2026-10-23' ? 'Natt' : 'INS'),
    [old],
  );
  assert.equal(nights.length, 1);
  assert.equal(nights[0].end, 2);
  assert.equal(nights[0].halfEnd, true);
  // Per-person intervals choose the correct group; another person's transition
  // must not change this person's tour or its source colour.
  const members = [
      { id: 'a', groupId: 'g1', userEmail: 'test', row: 1, startDate: '2026-01-01', endDate: '2026-10-26' },
      { id: 'b', groupId: 'g2', userEmail: 'test', row: 1, startDate: '2026-10-26', endDate: null },
      { id: 'c', groupId: 'g1', userEmail: 'other', row: 1, startDate: '2026-01-01', endDate: null },
    ],
    p2 = { ...next, groupId: 'g2' },
    otherCol = { ...column, userEmail: 'other' };
  assert.equal(planning.baseTour([old, p2], column, '2026-10-25', members), 'INS');
  assert.equal(planning.baseTour([old, p2], column, '2026-10-26', members), 'FP');
  assert.equal(planning.baseTour([old, p2], otherCol, '2026-10-26', members), 'INS');
  assert.equal(planning.baseTour([old, p2], column, '2025-12-31', members), '');
  const semesterPeriod = {
    ...old,
    config: { ...config, tours: [{ code: 'Semester', color: '#327b76', passes: [], meal: false }] },
  };
  assert.equal(planning.pairedPlanningStyle('', 'Semester', semesterPeriod).backgroundColor, '#327b76');
  assert.equal(planning.pairedPlanningStyle('#abcdef', 'Semester', semesterPeriod).backgroundColor, '#abcdef');
  assert.equal(planning.pairedPlanningStyle('', 'INS', semesterPeriod), undefined);
  assert.equal(planning.colorStyle('red'), undefined);
  assert.equal(planning.colorStyle('#ffffff').color, '#171b1c');
  assert.equal(planning.colorStyle('#000000').color, '#ffffff');
  // Keystrokes and save state must not wake every field in the full-year grid.
  const isolated = client.planningSession('isolation'),
    a = client.planningEntry(isolated, '2026-10-23', 'a', 'task', ''),
    b = client.planningEntry(isolated, '2026-10-23', 'b', 'task', '');
  let noticesA = 0,
    noticesB = 0;
  const keyA = planning.cellKey(a.cell.day, a.cell.columnId, a.cell.field),
    keyB = planning.cellKey(b.cell.day, b.cell.columnId, b.cell.field);
  const stopA = client.subscribePlanningCell(isolated, keyA, () => noticesA++),
    stopB = client.subscribePlanningCell(isolated, keyB, () => noticesB++);
  client.editPlanning(isolated, a, 'En cell');
  assert.equal(noticesA, 1);
  assert.equal(noticesB, 0);
  assert.equal(client.planningCellVersion(isolated, keyA), 1);
  assert.equal(client.planningCellVersion(isolated, keyB), 0);
  stopA();
  stopB();
  assert.equal(isolated.cellListeners.size, 0);
  const nightPeriod = {
    ...old,
    config: {
      ...config,
      tours: [
        ...config.tours,
        { code: 'Natt', passes: [{ start: '21:00', end: '06:45', type: 'Arbete' }], meal: false, color: '#2877ab' },
      ],
    },
  };
  assert.equal(planning.planningTourStyle('Natt', nightPeriod).backgroundColor, '#2877ab');
  assert.equal(planning.planningTourStyle('natt', nightPeriod).backgroundColor, '#2877ab');
  assert.equal(planning.planningTourStyle('Egen text', nightPeriod), undefined);
  assert.equal(planning.nightFlags('Natt', nightPeriod).starts, true);
  const variants = [
      { id: 'red', code: 'INS', color: '#b00000', meal: false, passes: [] },
      { id: 'blue', code: 'INS', color: '#2877ab', meal: false, passes: [] },
    ],
    variantConfig = { ...config, tours: variants, pattern: [Array(7).fill(dates.tourValue(variants[1]))] };
  assert.equal(dates.tourLabel(variantConfig, dates.tourValue(variants[1])), 'INS');
  assert.equal(dates.tourStyle(variantConfig, dates.tourValue(variants[1])).backgroundColor, '#2877ab');
  assert.equal(dates.tourStyle(variantConfig, dates.tourValue(variants[0])).backgroundColor, '#b00000');
  const reordered = dates.moveScheduleTours(variants, 'red', 'blue');
  assert.deepEqual(
    reordered.map(t => t.id),
    ['blue', 'red'],
  );
  assert.equal(dates.findTour({ ...variantConfig, tours: reordered }, variantConfig.pattern[0][0]).id, 'blue');
  assert.equal(
    dates.tourStyle({ ...variantConfig, tours: reordered }, dates.tourKey(variants[0])).backgroundColor,
    '#b00000',
  );
  assert.deepEqual(
    variants.map(t => t.id),
    ['red', 'blue'],
  );
  assert.equal(dates.moveScheduleTours(variants, 'missing', 'blue'), variants);
  const changedConfig = {
    ...variantConfig,
    tours: variants.map(t => (t.id === 'blue' ? { ...t, code: 'INS ny', color: '#008800' } : t)),
  };
  assert.equal(dates.tourLabel(changedConfig, dates.tourValue(variants[1])), 'INS ny');
  assert.equal(dates.tourStyle(changedConfig, dates.tourValue(variants[1])).backgroundColor, '#008800');
  assert.equal(dates.tourStyle(changedConfig, dates.tourValue(variants[0])).backgroundColor, '#b00000');
  assert.equal(
    dates.tourStyle({ ...variantConfig, tours: [] }, dates.tourValue(variants[1])).backgroundColor,
    '#2877ab',
  );
  assert.equal(dates.tourLabel({ ...variantConfig, tours: [] }, dates.tourValue(variants[1])), 'INS');
  const normalized = dates.normalizeScheduleConfig({
    ...config,
    tours: variants.map(({ id, ...t }) => t),
    pattern: [Array(7).fill('INS')],
  });
  assert.equal(new Set(normalized.tours.map(t => t.id)).size, 2);
  assert.equal(dates.findTour(normalized, normalized.pattern[0][0]).id, normalized.tours[0].id);
  const copied = dates.copyScheduleTours(variantConfig, normalized);
  assert.ok(copied.some(t => t.color === '#2877ab'));
  assert.ok(copied.some(t => t.id === normalized.tours[0].id));
  const nightVariant = { ...variants[1], code: 'Natt', passes: [{ start: '21:00', end: '06:45', type: 'Arbete' }] },
    np = { ...nightPeriod, config: { ...config, tours: [nightVariant] } };
  assert.equal(planning.nightFlags(dates.tourValue(nightVariant), np).starts, true);
  assert.equal(planning.planningTourStyle(dates.tourValue(nightVariant), np).backgroundColor, '#2877ab');
  const originalFetch = global.fetch,
    requests = [];
  let release;
  global.fetch = async (_url, init) => {
    const b = JSON.parse(init.body);
    requests.push(b);
    if (requests.length === 1) await new Promise(r => (release = r));
    return Response.json({
      cell: {
        day: b.day,
        columnId: b.columnId,
        field: b.field,
        value: b.value,
        revision: b.revision + 1,
        updatedAt: 1,
        updatedBy: 'Test',
      },
    });
  };
  const session = client.planningSession('test'),
    entry = client.planningEntry(session, '2026-10-23', 'col', 'task', '');
  client.editPlanning(session, entry, 'Första');
  const saving = client.savePlanning(session, entry);
  client.editPlanning(session, entry, 'Senare text');
  release();
  await saving;
  assert.equal(entry.value, 'Senare text');
  assert.equal(entry.cell.value, 'Första');
  assert.equal(requests.length, 1);
  await client.flushPlanning();
  assert.equal(requests.length, 2);
  assert.equal(requests[1].revision, 1);
  assert.equal(entry.cell.value, 'Senare text');
  assert.equal(client.planningPending(), false);
  global.fetch = async () => Response.json({ error: 'Offline' }, { status: 503 });
  client.editPlanning(session, entry, 'Text finns kvar');
  await assert.rejects(client.flushPlanning(), /Offline/);
  assert.equal(entry.value, 'Text finns kvar');
  assert.equal(client.planningPending(), true);
  global.fetch = async () =>
    Response.json({ error: 'Ändrad', conflict: { value: 'Annan text', revision: 8 } }, { status: 409 });
  await assert.rejects(client.savePlanning(session, entry), /Ändrad/);
  await client.resolvePlanning(session, entry, false);
  assert.equal(entry.value, 'Annan text');
  assert.equal(entry.cell.revision, 8);
  assert.equal(client.planningPending(), false);
  const pristine = client.planningEntry(session, '2026-10-24', 'col', 'tour', 'INS');
  client.planningEntry(session, '2026-10-24', 'col', 'tour', 'FP');
  assert.equal(pristine.value, 'FP');
  client.editPlanning(session, pristine, 'Min tur');
  client.planningEntry(session, '2026-10-24', 'col', 'tour', 'INS');
  assert.equal(pristine.value, 'Min tur');
  client.forgetPlanning();
  global.fetch = originalFetch;
  console.log(
    'Planning checks passed: ISO weeks, leap year, dated tours, continuous nights, rapid edits, retry, conflict and preserved text.',
  );
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
