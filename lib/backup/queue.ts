import type { PoolClient } from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import { backupDestination, googleDriveConfig, stableName } from './googledrive';
import { backupDue, optionsFromRow, selectedPath } from './options';
import baseItems from '../../app/items.json';
import { moduleNames } from '../../app/panel-types';
import { reportDate, reportFileBase, reportFileType, type ReportInput, type ReportKind } from './report';
export type BackupJob = { path: string; kind: 'json' | 'text' | 'document' | 'protocol' | 'planning'; payload: any };
const tableNames = [
  'panel_items',
  'panel_preferences',
  'panel_notes',
  'panel_notice_reads',
  'display_orders',
  'panel_module_access',
  'schedule_groups',
  'schedule_assignments',
  'schedule_wishes',
  'schedule_memberships',
  'planning_columns',
  'planning_column_versions',
  'planning_cells',
  'planning_settings',
  'planning_schedule_periods',
  'planning_suggestions',
  'planning_log',
  'planning_mail_settings',
  'planning_operational_settings',
  'planning_operational_overrides',
  'students',
  'student_supervisor_events',
  'student_supervisor_revisions',
  'personnel',
  'assessments',
  'comments',
  'moment_edits',
  'custom_moments',
  'deleted_moments',
  'hidden_moments',
  'kp_moments',
  'kp_submoments',
  'student_kp_assessments',
  'exam_templates',
  'student_examinations',
  'iu_moments',
  'iu_simulator_groups',
  'iu_scenarios',
  'iu_operational_categories',
  'personnel_followups',
  'personnel_followup_drafts',
  'personnel_annual_reviews',
  'personnel_student_archives',
  'backup_protocol_history',
] as const;
const groups: Record<string, string> = {
  task: 'tasks',
  notice: 'notices',
  introduction: 'introduction',
  reminder: 'reminders',
};
export async function snapshot(c: PoolClient) {
  const result: Record<string, any[]> = {},
    order: Record<string, string> = {
      planning_columns: ' ORDER BY position,lower(title),id',
      planning_schedule_periods: ' ORDER BY start_date,created_at,id',
      schedule_memberships: ' ORDER BY start_date',
    };
  for (const table of tableNames)
    result[table] = JSON.parse(JSON.stringify((await c.query('SELECT * FROM ' + table + (order[table] || ''))).rows));
  for (const table of tableNames)
    if (!order[table])
      result[table].sort((a, b) => JSON.stringify(canonical(a)).localeCompare(JSON.stringify(canonical(b))));
  result.users = (await c.query('SELECT email,name,role,disabled_at FROM users')).rows;
  return result;
}
export function buildJobs(s: Record<string, any[]>, stamp: string): BackupJob[] {
  const jobs: BackupJob[] = [],
    people = new Map([...s.students, ...s.personnel].map(p => [p.id, p])),
    names = new Map(s.users.map(u => [u.email, u.name]));
  const add = (path: string, kind: BackupJob['kind'], payload: any) => jobs.push({ path, kind, payload });
  const root = 'Instruktörspanel/';
  const owner = (email: string) => 'Privat/' + stableName(names.get(email) || email, email);
  for (const [kind, name] of Object.entries(moduleNames))
    add(root + name + '/Innehåll.json', 'json', {
      module: kind,
      items: [],
      note: 'Privata uppgifter ligger i separata personmappar. Google Drive-bibliotekets åtkomst styrs separat.',
    });
  for (const [kind, name] of Object.entries(moduleNames)) {
    const items = s.panel_items.filter(i => groups[i.kind] === kind);
    const shared = items.filter(i => !i.owner_email);
    if (items.length) {
      add(root + name + '/Gemensamt/Innehåll.json', 'json', shared);
      add(root + name + '/Gemensamt/Innehåll.txt', 'text', shared);
      for (const email of new Set(items.map(i => i.owner_email).filter(Boolean))) {
        const rows = items.filter(i => i.owner_email === email);
        add(root + name + '/' + owner(email) + '/Innehåll.json', 'json', rows);
        add(root + name + '/' + owner(email) + '/Innehåll.txt', 'text', rows);
      }
    }
  }
  for (const p of s.panel_preferences) {
    const folder = owner(p.user_email);
    for (const [module, key] of [
      ['Mina favoriter', 'favorites'],
      ['Mina snabbåtgärder', 'shortcuts'],
      ['Introduktion för nya instruktörer', 'introduction'],
    ] as const) {
      add(root + module + '/' + folder + '/Innehåll.json', 'json', p.data[key] || []);
      add(root + module + '/' + folder + '/Innehåll.txt', 'text', p.data[key] || []);
    }
    add(root + 'Panelinställningar/' + folder + '/Inställningar.json', 'json', p);
  }
  for (const n of s.panel_notes)
    add(root + 'Anteckningar/' + (n.owner_email ? owner(n.owner_email) : 'Gemensamt') + '/Anteckningar', 'document', n);
  add(root + 'Panelinställningar/Modulåtkomst.json', 'json', s.panel_module_access);
  add(root + 'Anslagstavla/Läskvitton.json', 'json', s.panel_notice_reads);
  add(root + 'Panelinställningar/Ordning.json', 'json', s.display_orders);
  add(root + 'Grundschema/Grundscheman.json', 'json', {
    groups: s.schedule_groups,
    assignments: s.schedule_assignments,
    wishes: s.schedule_wishes,
    memberships: s.schedule_memberships,
  });
  add(root + 'Grundschema/Grundscheman.txt', 'text', s.schedule_groups);
  const planning = {
    columnVersions: s.planning_column_versions,
    columns: s.planning_columns.filter(c => !c.deleted_at).map(c => ({ ...c, userEmail: c.user_email })),
    cells: s.planning_cells.map(c => ({ ...c, day: String(c.day).slice(0, 10), columnId: c.column_id })),
    periods: s.planning_schedule_periods.map(p => ({
      ...p,
      groupId: p.group_id,
      startDate: String(p.start_date).slice(0, 10),
      listChange: p.list_change,
    })),
    memberships: s.schedule_memberships.map(m => ({
      ...m,
      userEmail: m.user_email,
      groupId: m.group_id,
      startDate: String(m.start_date).slice(0, 10),
      endDate: m.end_date ? String(m.end_date).slice(0, 10) : null,
      row: m.row_number,
    })),
    operational: s.planning_operational_settings[0] || { config: null },
    operationalOverrides: s.planning_operational_overrides.map(o => ({ ...o, columnId: o.column_id })),
  };
  add(root + 'Planering/Planeringsdata.json', 'json', {
    ...planning,
    allColumns: s.planning_columns,
    columnVersions: s.planning_column_versions,
    settings: s.planning_settings,
    suggestions: s.planning_suggestions,
    mailSettings: s.planning_mail_settings,
  });
  add(root + 'Planering/Planeringslogg.json', 'json', s.planning_log);
  add(root + 'Planering/Planeringslogg.txt', 'text', s.planning_log);
  const years = new Set<number>([
    Number(stamp.slice(0, 4)),
    Number(stamp.slice(0, 4)) + 1,
    ...planning.cells.map(c => Number(c.day.slice(0, 4))),
    ...planning.periods.map(p => Number(p.startDate.slice(0, 4))),
    ...s.schedule_groups.map(g => Number(g.config.year)),
    ...planning.periods.filter(p => p.config.validUntil).map(p => Number(p.config.validUntil.slice(0, 4))),
  ]);
  const validYears = [...years].filter(y => y >= 2020 && y <= 2099);
  for (let y = Math.min(...validYears); y <= Math.max(...validYears); y++) years.add(y);
  for (const year of [...years].filter(y => y >= 2020 && y <= 2099).sort())
    add(root + 'Planering/Planering_' + year + '.xlsx', 'planning', { data: planning, year });
  add(root + 'Bedömningsunderlag/Underlag.json', 'json', {
    baseItems,
    ...Object.fromEntries(
      [
        'moment_edits',
        'custom_moments',
        'deleted_moments',
        'hidden_moments',
        'kp_moments',
        'kp_submoments',
        'exam_templates',
        'iu_moments',
        'iu_simulator_groups',
        'iu_scenarios',
        'iu_operational_categories',
      ].map(k => [k, s[k]]),
    ),
  });
  for (const h of s.backup_protocol_history)
    if (!people.has(h.person_id)) people.set(h.person_id, { id: h.person_id, name: h.person_name });
  const folderFor = (id: string) => {
    const student = s.students.find(p => p.id === id && !p.moved_at),
      staff = s.personnel.find(p => p.id === id && !p.moved_at);
    return (staff ? 'Personal' : 'Elever') + '/' + stableName((staff || student || people.get(id))?.name || id, id);
  };
  for (const p of people.values()) {
    const folder = folderFor(p.id);
    add(folder + '/Person.json', 'json', p);
    const events = (s.student_supervisor_events || []).filter(e => e.student_id === p.id);
    if (events.length) add(folder + '/Handledarhistorik.json', 'json', events);
  }
  // Assessment PDFs follow the app's print layout and file names (Namn_Typ_ÅÅMMDD.pdf).
  const used = new Set<string>(),
    nameOf = (id: string) => people.get(id)?.name || id;
  const report = (id: string, sub: string, input: ReportInput) => {
    const dir = folderFor(id) + '/' + sub + '/',
      base = reportFileBase(input.name, reportFileType(input), reportDate(input));
    let path = dir + base;
    for (let n = 2; used.has(path); n++) path = dir + base + '_' + n;
    used.add(path);
    add(path, 'protocol', input);
  };
  const supervisorEvents = (id: string) =>
    (s.student_supervisor_events || [])
      .filter(e => e.student_id === id)
      .map(e => ({
        id: e.id,
        studentId: e.student_id,
        supervisorEmail: e.supervisor_email,
        supervisorName: e.supervisor_name,
        from: String(e.effective_from).slice(0, 10),
      }));
  const deleted = new Set((s.deleted_moments || []).map(d => Number(d.item_id))),
    hidden = new Set((s.hidden_moments || []).filter(h => h.area === 'student').map(h => Number(h.moment_id)));
  for (const p of s.students) {
    const assessments = s.assessments.filter(a => a.student_id === p.id),
      comments = s.comments
        .filter(a => a.student_id === p.id && !a.deleted_at)
        .map(c => ({
          ...c,
          itemId: Number(c.item_id),
          createdAt: c.created_at,
          authorName: names.get(c.author_email) || c.author_email,
        })),
      edits = new Map(s.moment_edits.map(i => [Number(i.item_id), i]));
    const items = [
      ...baseItems.map(i => ({ ...i, ...edits.get(i.id) })),
      ...s.custom_moments.map(i => ({ ...i, id: 1000000 + Number(i.id) })),
    ]
      .map(i => ({
        ...i,
        assessment: (() => {
          const a = assessments.find(a => Number(a.item_id) === i.id);
          return a ? { ...a, updatedByName: names.get(a.updated_by) || a.updated_by, updatedAt: a.updated_at } : null;
        })(),
      }))
      .filter(i => i.assessment || comments.some(c => c.itemId === i.id) || (!deleted.has(i.id) && !hidden.has(i.id)));
    if (items.some(i => i.assessment) || comments.length) {
      const kp = Object.fromEntries(
        s.student_kp_assessments
          .filter(a => a.student_id === p.id)
          .map(a => [a.kind, a.saved_data || (a.is_draft ? 'started' : 'none')]),
      );
      report(p.id, 'Elevbedömning', {
        kind: 'Elevbedömning',
        name: p.name,
        protocol: { items, comments },
        kp,
        supervisors: supervisorEvents(p.id),
      });
    }
  }
  const iuTemplate = (f: any) =>
    f.template_snapshot ||
    f.templateSnapshot || {
      op: s.iu_moments.filter(m => m.kind === 'op'),
      chef: [],
      simulator: s.iu_simulator_groups.map(g => ({
        ...g,
        rows: s.iu_moments.filter(m => m.simulator_group_id === g.id).map(m => ({ ...m, max: m.max_score })),
      })),
      passingScore: 40,
    };
  const simulatorFor = (id: string, date: string) =>
    s.personnel_followups
      .filter(
        f =>
          f.personnel_id === id &&
          f.kind === 'simulator' &&
          String(f.followup_date).startsWith(String(date).slice(0, 4) + '-'),
      )
      .sort(
        (a, b) =>
          String(b.followup_date).localeCompare(String(a.followup_date)) ||
          Number(b.created_at ?? b.updated_at) - Number(a.created_at ?? a.updated_at) ||
          String(b.id).localeCompare(String(a.id)),
      )[0];
  // A scenario protocol is printed with the latest saved protocol of every other scenario that year.
  const scenarioOrder = [...(s.iu_scenarios || [])]
    .sort((a, b) => Number(a.position) - Number(b.position) || String(a.id).localeCompare(String(b.id)))
    .map(x => x.id);
  const scenarioCompanions = (id: string, f: any) => {
    const year = String(f.followup_date).slice(0, 4),
      latest = new Map<string, any>();
    for (const c of [...s.personnel_followups]
      .filter(
        c =>
          c.personnel_id === id &&
          c.kind !== f.kind &&
          String(c.kind).startsWith('scenario:') &&
          String(c.followup_date).startsWith(year + '-'),
      )
      .sort(
        (a, b) =>
          String(b.followup_date).localeCompare(String(a.followup_date)) || Number(b.updated_at) - Number(a.updated_at),
      ))
      if (!latest.has(c.kind)) latest.set(c.kind, c);
    return { companions: [...latest.values()], scenarioOrder };
  };
  const followupInput = (id: string, kind: 'Operativ' | 'Simulator', f: any): ReportInput => {
    const date = String(f.followup_date ?? f.followupDate ?? ''),
      sim = kind === 'Operativ' ? simulatorFor(id, date) : undefined;
    const scenario = String(f.kind || '').startsWith('scenario:') && f.id ? scenarioCompanions(id, f) : null;
    return {
      kind,
      name: nameOf(id),
      protocol: { ...f, template_snapshot: iuTemplate(f) },
      ...(kind === 'Operativ' ? { simulator: sim ? { outcome: sim.outcome || '' } : null } : {}),
      ...(scenario || {}),
    };
  };
  for (const f of s.personnel_followups)
    report(
      f.personnel_id,
      f.kind === 'op' ? 'Operativ' : 'Simulator',
      followupInput(f.personnel_id, f.kind === 'op' ? 'Operativ' : 'Simulator', f),
    );
  for (const a of s.student_kp_assessments) {
    if (a.saved_data)
      report(a.student_id, a.kind, { kind: a.kind, name: nameOf(a.student_id), protocol: a.saved_data });
    if (a.is_draft) add(folderFor(a.student_id) + '/Pågående/' + a.kind + '.json', 'json', a.data);
  }
  for (const a of s.student_examinations) {
    if (a.saved_data)
      report(a.student_id, 'Examen', { kind: 'Examen', name: nameOf(a.student_id), protocol: a.saved_data });
    if (a.is_draft) add(folderFor(a.student_id) + '/Pågående/Examen.json', 'json', a.data);
  }
  for (const h of [...s.backup_protocol_history].sort(
    (a, b) => Number(a.created_at) - Number(b.created_at) || String(a.id).localeCompare(String(b.id)),
  )) {
    if (!['KP1', 'KP2', 'Examen', 'Operativ', 'Simulator', 'Elevbedömning'].includes(h.kind)) continue;
    const kind = h.kind as ReportKind;
    report(
      h.person_id,
      kind + '/Historik',
      kind === 'Operativ' || kind === 'Simulator'
        ? followupInput(h.person_id, kind, h.payload)
        : { kind, name: h.person_name || nameOf(h.person_id), protocol: h.payload },
    );
  }
  for (const a of [...s.personnel_student_archives].sort(
    (x, y) => Number(x.event_at) - Number(y.event_at) || String(x.id).localeCompare(String(y.id)),
  )) {
    const p = a.payload,
      kind: ReportKind = a.kind === 'student' ? 'Elevbedömning' : a.kind;
    report(a.personnel_id, 'Elevhistorik/' + kind, {
      kind,
      name: p.name || nameOf(a.personnel_id),
      protocol: p.protocol || p,
      archived: {
        eventAt: Number(a.event_at),
        authorName: names.get(a.created_by) || a.created_by,
        isDraft: !!p.isDraft,
      },
    });
  }
  for (const d of s.personnel_followup_drafts.filter(d => d.form))
    add(folderFor(d.personnel_id) + '/Pågående/' + d.kind + '.json', 'json', d);
  add('Exportinformation.json', 'json', {
    createdAt: stamp,
    format: 'tc-boden-googledrive-v1',
    jobs: jobs.map(j => ({ path: j.path, kind: j.kind })),
    description:
      'Fristående reservexport av sparat innehåll. Inga inloggningshemligheter. Inte en fullständig databasåterställning.',
  });
  return jobs;
}
export async function enqueueBackup(c: PoolClient, actor: string, force = false) {
  if (!googleDriveConfig().configured) throw Error('Konfigurera Google Drive-anslutningen i Netlify först.');
  const destination = await backupDestination(c);
  if (!destination) return force ? Promise.reject(Error('Anslut Google Drive först.')) : null;
  await c.query('BEGIN');
  try {
    const settings = (await c.query('SELECT * FROM sharepoint_backup_settings WHERE id=1 FOR UPDATE')).rows[0];
    const active = (
      await c.query("SELECT id FROM sharepoint_backup_runs WHERE state IN('preparing','queued','running')")
    ).rows[0];
    if (!active && !force && !settings?.enabled) {
      await c.query('COMMIT');
      return null;
    }
    if (!settings?.restricted_confirmed) throw Error('Bekräfta först att backupbiblioteket har begränsad åtkomst.');
    if (active) {
      await c.query('COMMIT');
      return active.id;
    }
    if (!force && !backupDue(settings)) {
      await c.query('COMMIT');
      return null;
    }
    const now = Date.now(),
      stamp = new Date(now).toISOString(),
      id = randomUUID(),
      folder = stamp.replace(/[:.]/g, '-') + '_' + id.slice(0, 8);
    await c.query(
      "INSERT INTO sharepoint_backup_runs(id,created_at,created_by,folder,destination,state,configuration) VALUES($1,$2,$3,$4,$5::jsonb,'preparing',$6::jsonb)",
      [id, now, actor, folder, JSON.stringify(destination), JSON.stringify(optionsFromRow(settings))],
    );
    await c.query('UPDATE sharepoint_backup_settings SET last_queued_at=$1 WHERE id=1', [now]);
    await c.query('COMMIT');
    return id;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}
// Run inside the background function, not the short scheduler or an interactive HTTP request.
export async function prepareBackup(c: PoolClient, runId: string) {
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    const run = (await c.query('SELECT * FROM sharepoint_backup_runs WHERE id=$1 FOR UPDATE', [runId])).rows[0];
    if (run?.state !== 'preparing') {
      await c.query('COMMIT');
      return;
    }
    const jobs = await prepareJobs(c, run, buildJobs(await snapshot(c), new Date().toISOString()));
    for (let i = 0; i < jobs.length; i += 20) {
      const chunk = jobs.slice(i, i + 20).map(j => ({ id: randomUUID(), run_id: runId, ...j }));
      await c.query(
        'INSERT INTO sharepoint_backup_jobs(id,run_id,path,kind,payload,content_hash) SELECT id,run_id,path,kind,payload,content_hash FROM jsonb_to_recordset($1::jsonb) AS x(id text,run_id text,path text,kind text,payload jsonb,content_hash text)',
        [JSON.stringify(chunk)],
      );
    }
    await c.query("UPDATE sharepoint_backup_runs SET state='queued',error='' WHERE id=$1", [runId]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
}

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(k => [k, canonical(value[k])]),
    );
  return value;
}
export const destinationKey = (destination: any) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(destination)))
    .digest('hex');
export const jobHash = (job: BackupJob) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(['backup-render-v3', job.kind, job.payload])))
    .digest('hex');
export async function prepareJobs(c: PoolClient, run: any, allJobs: BackupJob[]) {
  const options = { ...optionsFromRow({}), ...run.configuration },
    catalog = allJobs.filter(j => j.path !== 'Exportinformation.json'),
    selected = catalog.filter(j => options.copyMode !== 'selected' || selectedPath(j.path, options.selectedPaths));
  if (options.copyMode === 'selected' && !selected.length)
    throw Error('Inga valda filer finns kvar. Välj innehåll igen.');
  const previous = new Map<string, any>(
    (
      await c.query('SELECT path,content_hash,folder,kind FROM sharepoint_backup_files WHERE destination_key=$1', [
        destinationKey(run.destination),
      ])
    ).rows.map(f => [f.path, f]),
  );
  const indexed = selected.map(j => ({ ...j, content_hash: jobHash(j) })),
    jobs = indexed.filter(j => options.copyMode !== 'changed' || previous.get(j.path)?.content_hash !== j.content_hash);
  const uploaded = new Set(jobs.map(j => j.path));
  const manifest = {
    format: 'tc-boden-googledrive-v2',
    createdAt: new Date().toISOString(),
    copyMode: options.copyMode,
    selectedPaths: options.selectedPaths,
    copied: jobs.length,
    unchanged: selected.length - jobs.length,
    files: indexed.map(j => ({
      path: j.path,
      kind: j.kind,
      outputs:
        j.kind === 'document'
          ? ['.json', '.docx', '.pdf'].map(ext => j.path + ext)
          : j.kind === 'protocol'
            ? [j.path + '.pdf']
            : [j.path],
      folder: uploaded.has(j.path) ? run.folder : previous.get(j.path)!.folder,
      copied: uploaded.has(j.path),
    })),
    removedSinceEarlierCopies:
      options.copyMode === 'changed' ? [...previous.keys()].filter(p => !catalog.some(j => j.path === p)) : [],
    note: 'Endast uppdaterade filer är en ändringskopia. Oförändrade filer ligger kvar i tidigare mappar enligt files[].folder. Alla filer som behövs för denna kopia listas här. Äldre kopior raderas inte.',
  };
  const overview =
    'TC Boden – filöversikt\nKopieringsläge: ' +
    options.copyMode +
    '\nKopierade exportgrupper: ' +
    manifest.copied +
    ' · Oförändrade: ' +
    manifest.unchanged +
    '\n\n' +
    manifest.files
      .flatMap(f =>
        f.outputs.map(
          path =>
            path +
            '\nMapp: ' +
            f.folder +
            '\n' +
            (f.copied ? 'Kopierad i denna körning' : 'Oförändrad, öppna den tidigare mappen') +
            '\n',
        ),
      )
      .join('\n');
  return [
    ...jobs,
    { path: 'Exportinformation.json', kind: 'json' as const, payload: manifest, content_hash: '' },
    { path: 'Filöversikt.txt', kind: 'text' as const, payload: overview, content_hash: '' },
  ];
}
