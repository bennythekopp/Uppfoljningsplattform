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
    ts.transpileModule(fs.readFileSync(f, 'utf8'), {
      compilerOptions: { module: 1, target: 9, esModuleInterop: true, jsx: 4 },
    }).outputText,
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
(async () => {
  engine = new PGlite();
  const migrations = fs.readdirSync(root + '/netlify/database/migrations').sort();
  for (const f of migrations)
    await engine.exec(
      fs
        .readFileSync(root + '/netlify/database/migrations/' + f, 'utf8')
        .replace(
          "PERFORM pg_advisory_xact_lock(hashtextextended('schedule-membership:'||NEW.user_email,0));",
          'PERFORM 1;',
        ),
    );
  // The migration can be run again without changing anything.
  await engine.exec(fs.readFileSync(root + '/netlify/database/migrations/0052_iu_scenarios.sql', 'utf8'));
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
  await engine.query(
    "INSERT INTO personnel(id,name,created_at,created_by) VALUES('staff','Per Personal',0,'admin@test')",
  );
  const scenariosAPI = require(root + '/app/api/personnel/scenarios/route.ts'),
    simAPI = require(root + '/app/api/personnel/simulator-moments/route.ts'),
    momentsAPI = require(root + '/app/api/personnel/moments/route.ts'),
    followups = require(root + '/app/api/personnel/followups/route.ts'),
    drafts = require(root + '/app/api/personnel/drafts/route.ts'),
    annual = require(root + '/app/api/personnel/annual/route.ts'),
    people = require(root + '/app/api/personnel/route.ts');
  // Two scenarios exist after the migration; the original simulator moments belong to Scenario 1.
  token = 'b'.repeat(64);
  let list = await call(scenariosAPI, 'GET', '/api/personnel/scenarios');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.map(s => s.title),
    ['Scenario 1', 'Scenario 2'],
  );
  token = 'c'.repeat(64);
  assert.equal(
    (await call(scenariosAPI, 'POST', '/api/personnel/scenarios', { title: 'Otillåtet', passingScore: 1 })).status,
    403,
  );
  // Instructors can add scenarios and moments.
  token = 'b'.repeat(64);
  const created = await call(scenariosAPI, 'POST', '/api/personnel/scenarios', {
    title: 'Scenario 3',
    description: 'Nytt',
    passingScore: 7,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(
    (await call(scenariosAPI, 'POST', '/api/personnel/scenarios', { title: '', passingScore: 7 })).status,
    400,
  );
  assert.equal(
    (
      await call(scenariosAPI, 'PUT', '/api/personnel/scenarios', {
        id: 'scenario-2',
        title: 'Scenario 2',
        passingScore: 6,
      })
    ).status,
    200,
  );
  const group = await call(simAPI, 'POST', '/api/personnel/simulator-moments', {
    title: 'Nödläge',
    description: '',
    scenarioId: 'scenario-2',
    children: [
      { title: 'Larmar', description: '', maxScore: 5 },
      { title: 'Dokumenterar', description: '', maxScore: 3 },
    ],
  });
  assert.equal(group.status, 200, JSON.stringify(group.body));
  assert.equal(
    (await call(scenariosAPI, 'DELETE', '/api/personnel/scenarios', { id: 'scenario-2' })).status,
    409,
    'scenario with moments cannot be removed',
  );
  assert.equal((await call(scenariosAPI, 'DELETE', '/api/personnel/scenarios', { id: created.body.id })).status, 200);
  const moments = (await call(momentsAPI, 'GET', '/api/personnel/moments')).body;
  assert.deepEqual(
    moments.scenarios.map(s => s.id),
    ['scenario-1', 'scenario-2'],
  );
  const s2 = moments.template.simulator.filter(s => s.scenarioId === 'scenario-2');
  assert.equal(s2.length, 1);
  assert.ok(
    moments.template.simulator.some(s => s.scenarioId === 'scenario-1'),
    'original moments in scenario 1',
  );
  const rows = s2[0].rows;
  const kind = 'scenario:scenario-2',
    Y = require(root + '/app/followup-status.ts').stockholmYear(),
    date = Y + '-03-01';
  // Shared part: chef areas, news and exams with a retake; revisions protect concurrent edits.
  const { chefAreas } = require(root + '/app/iu-types.ts');
  const chef = chefAreas(moments.template);
  assert.ok(chef.length > 0, 'chef areas from the chef category');
  const data = {
    news: 'Ny TDOK',
    chef: { [chef[0].id]: { level: 'Gul', comment: 'Följ upp' } },
    exams: {
      systemH: [
        { id: 'h1', date: '2027-01-10', result: '55', outcome: 'failed' },
        { id: 'h2', date: '2027-02-01', result: '92,5', outcome: 'approved' },
      ],
      systemM: [{ id: 'm1', date: '2027-01-10', result: '88', outcome: 'approved' }],
      local: [],
    },
  };
  let a = await call(annual, 'PUT', '/api/personnel/annual', { personId: 'staff', year: Y, data, revision: 0 });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.data.exams.systemH[1].result, '92.5');
  assert.equal(a.body.data.exams.systemH[0].date, undefined, 'test dates are not stored');
  assert.equal(
    (await call(annual, 'PUT', '/api/personnel/annual', { personId: 'staff', year: Y, data, revision: 0 })).status,
    409,
  );
  assert.equal(
    (
      await call(annual, 'PUT', '/api/personnel/annual', {
        personId: 'staff',
        year: Y,
        data: { ...data, exams: { ...data.exams, local: [{ id: 'l1', date: '', result: '120', outcome: '' }] } },
        revision: 1,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(annual, 'PUT', '/api/personnel/annual', {
        personId: 'staff',
        year: Y,
        data: { ...data, chef: { okänd: { level: 'Grön' } } },
        revision: 1,
      })
    ).status,
    400,
  );
  assert.equal((await call(annual, 'GET', '/api/personnel/annual?personId=staff&year=' + Y)).body.revision, 1);
  // Draft and protocol per scenario, with the scenario's own pass mark and a copy of the shared part.
  const answers = { [rows[0].id]: { score: 4, comment: 'Bra' }, [rows[1].id]: { score: 2 } };
  let d = await call(drafts, 'PUT', '/api/personnel/drafts', {
    personId: 'staff',
    kind,
    revision: 0,
    form: {
      personId: 'staff',
      kind,
      followupDate: date,
      responsible: 'Erik Nilsson',
      detail: 'Script A',
      summary: '',
      news: '',
      localResult: '',
      centralResult: '',
      outcome: '',
      answers,
    },
  });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(
    (
      await call(drafts, 'PUT', '/api/personnel/drafts', {
        personId: 'staff',
        kind: 'scenario:finns-inte',
        revision: 0,
        form: {
          personId: 'staff',
          kind: 'scenario:finns-inte',
          followupDate: date,
          responsible: '',
          detail: '',
          summary: '',
          news: '',
          localResult: '',
          centralResult: '',
          outcome: '',
          answers: {},
        },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await call(followups, 'POST', '/api/personnel/followups', {
        personId: 'staff',
        kind,
        followupDate: date,
        responsible: 'Erik Nilsson',
        detail: 'Script A',
        summary: '',
        news: '',
        localResult: '',
        centralResult: '',
        outcome: 'approved',
        answers: { [rows[0].id]: { score: 9 } },
        draftRevision: d.body.revision,
      })
    ).status,
    400,
    'score above max rejected',
  );
  const saved = await call(followups, 'POST', '/api/personnel/followups', {
    personId: 'staff',
    kind,
    followupDate: date,
    responsible: 'Erik Nilsson',
    detail: 'Script A',
    summary: '',
    news: '',
    localResult: '',
    centralResult: '',
    outcome: 'approved',
    answers,
    draftRevision: d.body.revision,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.templateSnapshot.passingScore, 6);
  assert.equal(saved.body.templateSnapshot.scenario.title, 'Scenario 2');
  assert.equal(saved.body.templateSnapshot.simulator.length, 1);
  assert.equal(saved.body.annualSnapshot.data.news, 'Ny TDOK');
  assert.equal(
    saved.body.annualSnapshot.chefAreas.length,
    require(root + '/app/iu-types.ts').mandatoryAreas(moments.template).length,
  );
  const fetched = (await call(followups, 'GET', '/api/personnel/followups?personId=staff')).body;
  assert.equal(fetched[0].kind, kind);
  assert.equal(fetched[0].annualSnapshot.data.exams.systemH.length, 2);
  // Status per scenario; a legacy simulator protocol still uses only the original scenario's moments.
  const { followupTemplate } = require(root + '/app/iu-followup-server.ts'),
    { db } = require(root + '/app/database.ts');
  const legacy = await followupTemplate(db, 'simulator');
  assert.ok(legacy.simulator.every(s => s.scenarioId === 'scenario-1'));
  const staff = (await call(people, 'GET', '/api/personnel')).body.find(p => p.id === 'staff');
  assert.ok(kind in staff.outcomes);
  const { partStatus, personCompleted } = require(root + '/app/followup-status.ts'),
    store = { forms: {}, active: {} };
  const statusYear = Y,
    person = { ...staff, statusYear };
  assert.equal(partStatus(person, kind, store, statusYear), 'approved');
  assert.equal(personCompleted(person, store, statusYear, ['scenario:scenario-1', kind]), false);
  // Backup PDF uses the scenario name and includes the shared part.
  const { reportFileBase, reportFileType, reportDate, reportPdf } = require(root + '/lib/backup/report.ts');
  const row = (await engine.query('SELECT * FROM personnel_followups WHERE kind=$1', [kind])).rows[0];
  const input = { kind: 'Simulator', name: 'Per Personal', protocol: row };
  assert.equal(
    reportFileBase('Per Personal', reportFileType(input), reportDate(input)),
    'Per Personal_Scenario 2_' + Y.slice(2) + '0301',
  );
  const pdf = await reportPdf(input);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  // A second scenario protocol is printed together with the first, test results on top.
  const s1rows = moments.template.simulator.filter(x => x.scenarioId === 'scenario-1').flatMap(x => x.rows);
  const d1 = await call(drafts, 'PUT', '/api/personnel/drafts', {
    personId: 'staff',
    kind: 'scenario:scenario-1',
    revision: 0,
    form: {
      personId: 'staff',
      kind: 'scenario:scenario-1',
      followupDate: date,
      responsible: 'Erik Nilsson',
      detail: 'Script B',
      summary: '',
      news: '',
      localResult: '',
      centralResult: '',
      outcome: '',
      answers: { [s1rows[0].id]: { score: 1 } },
    },
  });
  assert.equal(
    (
      await call(followups, 'POST', '/api/personnel/followups', {
        personId: 'staff',
        kind: 'scenario:scenario-1',
        followupDate: date,
        responsible: 'Erik Nilsson',
        detail: 'Script B',
        summary: '',
        news: '',
        localResult: '',
        centralResult: '',
        outcome: 'requires_completion',
        answers: { [s1rows[0].id]: { score: 1 } },
        draftRevision: d1.body.revision,
      })
    ).status,
    200,
  );
  const { snapshot, buildJobs } = require(root + '/lib/backup/queue.ts'),
    client = {
      query: async (sql, args) => {
        const r = await engine.query(sql, args);
        return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
      },
    };
  const job = buildJobs(await snapshot(client), new Date().toISOString()).find(
    j => j.kind === 'protocol' && j.path.endsWith('Per Personal_Scenario 2_' + Y.slice(2) + '0301'),
  );
  assert.ok(job, 'scenario protocol job');
  assert.equal(job.payload.companions.length, 1);
  const { buildReport } = require(root + '/lib/backup/report.ts'),
    headings = buildReport(job.payload)
      .blocks.filter(b => b.type === 'heading')
      .map(b => b.text);
  // The shared base (Obligatoriska ämnen with news) comes first, then each assessed scenario.
  assert.deepEqual(headings, ['Obligatoriska ämnen', 'Scenario 1', 'Scenario 2']);
  const subheadings = buildReport(job.payload)
    .blocks.filter(b => b.type === 'subheading')
    .map(b => b.text);
  // The base holds only Ämnen till chef; the other operational categories belong to the Operativ scenario.
  assert.ok(subheadings.includes('Ämnen till chef'), 'Ämnen till chef in the base');
  assert.ok(!subheadings.includes('Operativa moment'), 'operational moments are not in the base');
  const firstBase = buildReport(job.payload).blocks.slice(1, 3);
  assert.equal(firstBase[0].label, 'Nyheter och uppdateringar', 'news on top of the base');
  const header = buildReport(job.payload).headerLines;
  assert.deepEqual(
    header.map(l => l.label),
    ['System H', 'System M', 'Lokalt'],
  );
  assert.deepEqual(header[0].values, [
    { text: '55 %', tone: 'red' },
    { text: '92,5 %', tone: 'green' },
  ]);
  // A new Operativ protocol carries the shared base and leaves out its own chef areas.
  const opRows = moments.template.op.filter(a => a.categoryId !== 'op-category-chef');
  const dOp = await call(drafts, 'PUT', '/api/personnel/drafts', {
    personId: 'staff',
    kind: 'op',
    revision: 0,
    form: {
      personId: 'staff',
      kind: 'op',
      followupDate: date,
      responsible: 'Erik Nilsson',
      detail: 'Boden',
      summary: '',
      news: '',
      localResult: '',
      centralResult: '',
      outcome: '',
      answers: { [opRows[0].id]: { level: 'Grön' } },
    },
  });
  const op = await call(followups, 'POST', '/api/personnel/followups', {
    personId: 'staff',
    kind: 'op',
    followupDate: date,
    responsible: 'Erik Nilsson',
    detail: 'Boden',
    summary: '',
    news: '',
    localResult: '',
    centralResult: '',
    outcome: 'approved',
    answers: { [opRows[0].id]: { level: 'Grön' } },
    draftRevision: dOp.body.revision,
  });
  assert.equal(op.status, 200, JSON.stringify(op.body));
  assert.equal(op.body.annualSnapshot.data.news, 'Ny TDOK');
  assert.deepEqual(
    op.body.annualSnapshot.groups.map(g => g.id),
    ['op-category-chef'],
    'the copy holds only Ämnen till chef',
  );
  const opReport = buildReport({ kind: 'Operativ', name: 'Per Personal', protocol: op.body }),
    opHeadings = opReport.blocks.filter(b => b.type === 'heading').map(b => b.text);
  assert.deepEqual(opHeadings, ['Obligatoriska ämnen', 'Operativ']);
  assert.ok(opReport.blocks.some(b => b.type === 'detail' && b.label === 'Operativ sträcka' && b.text === 'Boden'));
  assert.equal(opReport.headerLines.length, 3);
  // In the backup Operativ is printed first among the year's assessments.
  const opJob = buildJobs(await snapshot(client), new Date().toISOString()).find(
    j => j.kind === 'protocol' && j.path.endsWith('Per Personal_Scenario 2_' + Y.slice(2) + '0301'),
  );
  assert.deepEqual(
    buildReport(opJob.payload)
      .blocks.filter(b => b.type === 'heading')
      .map(b => b.text),
    ['Obligatoriska ämnen', 'Operativ', 'Scenario 1', 'Scenario 2'],
  );
  // A level-assessed scenario: one overall level per moment with its delmoment as a checklist.
  const levelScenario = await call(scenariosAPI, 'POST', '/api/personnel/scenarios', {
    title: 'Helhet',
    description: '',
    passingScore: 0,
    assessment: 'level',
  });
  assert.equal(levelScenario.status, 200, JSON.stringify(levelScenario.body));
  assert.equal(
    (
      await call(simAPI, 'POST', '/api/personnel/simulator-moments', {
        title: 'Växling',
        description: '',
        scenarioId: levelScenario.body.id,
        children: [
          { title: 'Kontrollerar', description: '', maxScore: 0 },
          { title: 'Meddelar', description: '', maxScore: 0 },
        ],
      })
    ).status,
    200,
  );
  const levelTemplate = (await call(momentsAPI, 'GET', '/api/personnel/moments')).body.template;
  assert.equal(levelTemplate.scenarios.find(x => x.id === levelScenario.body.id).assessment, 'level');
  const levelSection = levelTemplate.simulator.find(x => x.scenarioId === levelScenario.body.id),
    levelKind = 'scenario:' + levelScenario.body.id;
  const levelForm = answers => ({
    personId: 'staff',
    kind: levelKind,
    followupDate: date,
    responsible: 'Erik Nilsson',
    detail: 'Script C',
    summary: '',
    news: '',
    localResult: '',
    centralResult: '',
    outcome: 'approved',
    answers,
  });
  const goodAnswers = { [levelSection.id]: { level: 'Gul', comment: 'Sen', checked: [levelSection.rows[0].id] } };
  const dl = await call(drafts, 'PUT', '/api/personnel/drafts', {
    personId: 'staff',
    kind: levelKind,
    revision: 0,
    form: levelForm(goodAnswers),
  });
  assert.equal(
    (
      await call(followups, 'POST', '/api/personnel/followups', {
        ...levelForm({ [levelSection.id]: { level: 'Gul', checked: ['okänd'] } }),
        draftRevision: dl.body.revision,
      })
    ).status,
    400,
    'unknown delmoment is rejected',
  );
  const levelSaved = await call(followups, 'POST', '/api/personnel/followups', {
    ...levelForm(goodAnswers),
    draftRevision: dl.body.revision,
  });
  assert.equal(levelSaved.status, 200, JSON.stringify(levelSaved.body));
  assert.equal(levelSaved.body.templateSnapshot.scenario.assessment, 'level');
  const levelReport = buildReport({ kind: 'Simulator', name: 'Per Personal', protocol: levelSaved.body });
  assert.ok(!levelReport.blocks.some(b => b.label === 'Poäng'), 'no points for a level-assessed scenario');
  const levelMoment = levelReport.blocks.find(b => b.type === 'moment' && b.title === 'Växling');
  assert.equal(levelMoment.badge.text, 'Anmärkning finns');
  assert.deepEqual(
    levelMoment.checklist.map(c => c.checked),
    [true, false],
  );
  // Operativ can be hidden from the list like any scenario.
  const visibilityAPI = require(root + '/app/api/moment-visibility/route.ts');
  assert.equal(
    (
      await call(visibilityAPI, 'POST', '/api/moment-visibility', {
        area: 'iu-scenario',
        id: 'op',
        hidden: true,
        previousHidden: false,
      })
    ).status,
    200,
  );
  assert.equal((await call(momentsAPI, 'GET', '/api/personnel/moments')).body.template.operativeHidden, true);
  // Hidden scenarios are marked so they are not offered for new assessments.
  const visibility = require(root + '/app/api/moment-visibility/route.ts');
  assert.equal(
    (
      await call(visibility, 'POST', '/api/moment-visibility', {
        area: 'iu-scenario',
        id: 'scenario-2',
        hidden: true,
        previousHidden: false,
      })
    ).status,
    200,
  );
  const afterHide = (await call(momentsAPI, 'GET', '/api/personnel/moments')).body.template.scenarios;
  assert.equal(afterHide.find(x => x.id === 'scenario-2').hidden, true);
  assert.equal(afterHide.find(x => x.id === 'scenario-1').hidden, false);
  const combined = await reportPdf(job.payload);
  if (process.env.QA_EXPORT_DIR) fs.writeFileSync(path.join(process.env.QA_EXPORT_DIR, 'combined.pdf'), combined);
  if (process.env.QA_EXPORT_DIR) {
    fs.mkdirSync(process.env.QA_EXPORT_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.QA_EXPORT_DIR, 'scenario.pdf'), pdf);
  }
  // Moving a student with an approved examination to Personal creates the IU 4-mån reminder.
  await engine.query(
    "INSERT INTO students(id,name,created_at,created_by) VALUES('elev','Test Elev',0,'qa'),('utan','Utan Examen',0,'qa')",
  );
  const examAPI = require(root + '/app/api/exam/assessments/route.ts'),
    move = require(root + '/app/api/people/move/route.ts');
  const exam = {
    outcome: 'approved',
    comment: '',
    answers: {},
    session: { date: '2026-01-31', route: 'Boden', scenarioId: '', assessor: 'Anna Svensson', coAssessor: '' },
    logs: [
      {
        id: 'l1',
        date: '2025-12-10',
        part: 'op',
        route: 'Luleå',
        scenarioId: '',
        scenarioTitle: '',
        assessor: 'Anna Svensson',
        coAssessor: '',
      },
      {
        id: 'l2',
        date: '2026-01-31',
        part: 'op',
        route: 'Boden',
        scenarioId: '',
        scenarioTitle: '',
        assessor: 'Anna Svensson',
        coAssessor: '',
      },
    ],
  };
  {
    const saved = await call(examAPI, 'POST', '/api/exam/assessments', { studentId: 'elev', revision: 0, data: exam });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  }
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM panel_items WHERE id='exam-iu-elev'")).rows[0].n,
    0,
    'no reminder when the examination is saved',
  );
  assert.equal((await call(move, 'POST', '/api/people/move', { id: 'elev', source: 'students' })).status, 200);
  let reminder = (await engine.query("SELECT * FROM panel_items WHERE id='exam-iu-elev'")).rows[0];
  assert.equal(reminder.kind, 'reminder');
  assert.equal(reminder.owner_email, null);
  assert.equal(reminder.data.title, 'IU 4-mån - Test Elev');
  assert.equal(
    reminder.data.due,
    '2026-04-30T23:59',
    '3 months after the last examination day, clamped to the month end, at 23.59',
  );
  assert.equal(reminder.data.body, 'Planera in\nBeställ samtal\nSkicka inbjudan\n\nGenomförs senast: 2026-05-31');
  // Moving back and forth keeps one reminder and its done state.
  await engine.query("UPDATE panel_items SET data=data||'{\"done\":true}'::jsonb WHERE id='exam-iu-elev'");
  assert.equal((await call(move, 'POST', '/api/people/move', { id: 'elev', source: 'personnel' })).status, 200);
  assert.equal((await call(move, 'POST', '/api/people/move', { id: 'elev', source: 'students' })).status, 200);
  reminder = (await engine.query("SELECT * FROM panel_items WHERE id LIKE 'exam-iu-%'")).rows;
  assert.equal(reminder.length, 1);
  assert.equal(reminder[0].data.done, true);
  assert.equal((await call(move, 'POST', '/api/people/move', { id: 'utan', source: 'students' })).status, 200);
  assert.equal(
    (await engine.query("SELECT count(*) AS n FROM panel_items WHERE id='exam-iu-utan'")).rows[0].n,
    0,
    'no reminder without an approved examination',
  );
  const dates = require(root + '/app/exam-reminder-date.ts');
  assert.equal(dates.addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(dates.iuReminder('Ny Person', [{ date: '2026-11-30' }]).due, '2027-02-28T23:59');
  console.log(
    'PASS IU scenarios: rerunnable migration, scenario CRUD and permissions, moments per scenario, shared chef areas/news/exams with retakes and revisions, per-scenario drafts/protocols with own pass mark and shared snapshot, status per scenario, legacy simulator unchanged, backup PDF, IU 4-mån reminder on move to Personal, Operativ as a scenario with the shared base, level-assessed scenarios, hidden scenarios and Operativ.',
  );
  await engine.close();
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
