import PDFDocument from 'pdfkit';
import { kpLevels, kpOutcomeLabel, kpOutcomeClass, type KPSaved } from '../../app/kp-types';
import { examMomentGroups, examOutcomeLabel, type ExamSaved } from '../../app/exam-types';
import { examResultFields, normalizeExamResults } from '../../app/exam-results-values';
import {
  operationalGroups,
  operationalWithoutChef,
  levelAssessed,
  examKeys,
  examLabels,
  normalizeAnnual,
  type AnnualSnapshot,
  type IUTemplate,
} from '../../app/iu-types';
import { formatPercentage } from '../../app/followup-values';
import { supervisorPeriods, type SupervisorEvent } from '../../app/supervisor-types';

/*
 * Backup PDFs for students and personnel mirror the A4 reports the app prints
 * (kp-assessment, exam-print, personnel and student prints), including the
 * file names produced by pdfFileName().
 */

export type Tone = 'green' | 'yellow' | 'red' | '';
type Badge = { text: string; tone: Tone };
type SummaryItem = { text: string; badge?: boolean; tone?: Tone };
type Block =
  | { type: 'heading'; text: string; pageBreak?: boolean; size?: number }
  | { type: 'subheading'; text: string }
  | { type: 'detail'; label: string; text: string }
  | { type: 'badges'; items: { label: string; badge: Badge }[] }
  | { type: 'textbox'; title: string; text: string }
  | { type: 'lines'; title: string; lines: string[] }
  | {
      type: 'moment';
      title: string;
      badge: Badge;
      compact?: boolean;
      meta?: string;
      checklist?: { checked: boolean; title: string }[];
      comment?: string;
      comments?: { author: string; time: string; body: string }[];
    }
  | { type: 'table'; headers: string[]; widths: number[]; rows: string[][] }
  | { type: 'empty'; text: string };
export type HeaderLine = { label: string; values: { text: string; tone: Tone }[] };
export type Report = {
  kicker: string;
  name: string;
  subtitle: string;
  summary: SummaryItem[];
  blocks: Block[];
  footer: string;
  headerLines?: HeaderLine[];
};
export type ReportKind = 'KP1' | 'KP2' | 'Examen' | 'Operativ' | 'Simulator' | 'Elevbedömning';
export type ReportInput = {
  kind: ReportKind;
  name: string;
  protocol: any;
  archived?: { eventAt: number; authorName?: string; isDraft?: boolean };
  simulator?: { outcome: string } | null;
  companions?: any[];
  scenarioOrder?: string[];
  supervisors?: SupervisorEvent[];
  kp?: Partial<Record<'KP1' | 'KP2', any>>;
  printedAt?: number;
};

const RED = '#a90000',
  TEXT = '#111111',
  MUTED = '#444444',
  mm = 72 / 25.4;
const stockholmDate = (value: number) => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
const stockholmTime = (value: number) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' });
const kpTone = (level: string): Tone =>
  (({ green: 'green', yellow: 'yellow', red: 'red' }) as Record<string, Tone>)[level] || '';
const swedishTone = (level: string): Tone =>
  (({ grön: 'green', gul: 'yellow', röd: 'red' }) as Record<string, Tone>)[String(level || '').toLowerCase()] || '';
const outcomeTone = (outcome: string): Tone =>
  outcome === 'approved' ? 'green' : outcome === 'requires_completion' ? 'red' : '';
const outcomeLabel = (outcome: string) =>
  outcome === 'approved' ? 'Godkänd' : outcome === 'requires_completion' ? 'Komplettering krävs' : 'Ej beslutad';
const iuLabels: Record<string, string> = {
  Grön: 'Utan anmärkning',
  Gul: 'Anmärkning finns',
  Röd: 'Komplettering krävs',
};

/** Same naming as pdfFileName() in app/pdf-print.ts: Namn_Typ_ÅÅMMDD (without extension). */
export function reportFileBase(name: string, kind: string, date?: string | number) {
  const iso = typeof date === 'number' ? stockholmDate(date) : date || '';
  const compact = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const stamp = compact ? compact[1].slice(-2) + compact[2] + compact[3] : 'utan-datum';
  const safe = (value: string) =>
    value
      .trim()
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '')
      .replace(/\s+/g, ' ');
  return `${safe(name) || 'Namnlös'}_${safe(kind)}_${stamp}`;
}
export function reportFileType(input: ReportInput) {
  if (input.kind === 'Operativ') return 'Praktisk kontroll';
  if (input.kind === 'Simulator') {
    const t = input.protocol?.templateSnapshot || input.protocol?.template_snapshot;
    if (t?.scenario?.title) return String(t.scenario.title);
  }
  return input.kind;
}
export function reportDate(input: ReportInput): string | number | undefined {
  const p = input.protocol || {};
  if (input.kind === 'KP1' || input.kind === 'KP2') return p.date || input.archived?.eventAt;
  if (input.kind === 'Examen')
    return (
      (p.logs || [])
        .map((l: any) => l.date)
        .filter(Boolean)
        .sort()
        .at(-1) ||
      p.session?.date ||
      input.archived?.eventAt
    );
  if (input.kind === 'Operativ' || input.kind === 'Simulator') return p.followupDate || p.followup_date;
  if (input.archived) return input.archived.eventAt;
  const stamps = [
    ...(p.items || []).map((i: any) => Number(i.assessment?.updatedAt || i.assessment?.updated_at || 0)),
    ...(p.comments || []).map((c: any) => Number(c.createdAt || c.created_at || 0)),
  ].filter(n => n > 0);
  return stamps.length ? Math.max(...stamps) : undefined;
}

function kpReport(input: ReportInput): Report {
  const p = input.protocol as KPSaved,
    kind = input.kind,
    archived = input.archived;
  const summary: SummaryItem[] = archived
    ? [
        { text: 'Sparat vid flytt till Personal' },
        ...(archived.authorName ? [{ text: 'Av: ' + archived.authorName }] : []),
        { text: 'Datum för bedömning: ' + (p.date || '') },
        { text: 'Bedömare: ' + (p.assessor || '') },
        { text: 'Provresultat: ' + (p.examPercent == null ? 'Ej angivet' : p.examPercent + ' %') },
        { text: kpOutcomeLabel(p), badge: true, tone: outcomeTone(kpOutcomeClass(p)) },
        ...(archived.isDraft ? [{ text: 'Pågående bedömning vid flytten' }] : []),
      ]
    : [
        { text: 'Bedömare: ' + (p.assessor || '') },
        { text: kpOutcomeLabel(p), badge: true, tone: outcomeTone(kpOutcomeClass(p)) },
        { text: 'Provresultat: ' + (p.examPercent == null ? 'Ej angivet' : p.examPercent + ' %') },
      ];
  return {
    kicker: archived ? 'TC BODEN · ELEVHISTORIK' : 'TC BODEN · ELEVENS BEDÖMNING',
    name: input.name,
    subtitle: kind + ' · ' + (archived ? stockholmDate(archived.eventAt) : p.date || ''),
    summary,
    blocks: (p.template || []).map(m => {
      const a = p.answers?.[m.id] || { level: '', comment: '', checked: [] };
      return {
        type: 'moment' as const,
        title: m.title,
        badge: { text: kpLevels.find(l => l.value === a.level)?.label || 'Ej bedömd', tone: kpTone(a.level) },
        checklist: (m.children || []).map(c => ({ checked: (a.checked || []).includes(c.id), title: c.title })),
        comment: a.comment || undefined,
      };
    }),
    footer: 'TC Boden · ' + kind,
  };
}
function examReport(input: ReportInput): Report {
  const p = input.protocol as ExamSaved,
    results = normalizeExamResults(p.examResults),
    blocks: Block[] = [];
  if (examResultFields.some(({ key }) => results[key] !== null))
    blocks.push({
      type: 'lines',
      title: 'Provresultat',
      lines: examResultFields.map(
        ({ key, label }) =>
          label + ': ' + (results[key] === null ? 'Ej angivet' : results[key]!.toLocaleString('sv-SE') + ' %'),
      ),
    });
  if (p.comment) blocks.push({ type: 'textbox', title: 'Kommentar', text: p.comment });
  blocks.push({ type: 'heading', text: 'Genomförandeloggar', size: 13 });
  blocks.push({
    type: 'table',
    headers: ['Datum', 'Del', 'Sträcka / scenario', 'Ansvarig'],
    widths: [0.18, 0.16, 0.36, 0.3],
    rows: (p.logs || []).map(l => [
      l.date,
      l.part === 'op' ? 'Operativ' : 'Simulator',
      (l.part === 'op' ? l.route : l.scenarioTitle) || '',
      l.assessor + (l.coAssessor ? ' / ' + l.coAssessor : ''),
    ]),
  });
  let first = true;
  for (const g of (p.template || []).filter(
    g => g.part === 'op' || (p.logs || []).some(l => l.scenarioId === g.id) || g.moments.some(m => p.answers?.[m.id]),
  )) {
    blocks.push({
      type: 'heading',
      text: g.part === 'op' ? 'Praktisk kontroll' : 'Simulator · ' + g.title,
      pageBreak: !first,
    });
    first = false;
    for (const category of examMomentGroups(g)) {
      if (category.title) blocks.push({ type: 'subheading', text: category.title });
      for (const m of category.moments) {
        const a = p.answers?.[m.id];
        blocks.push({
          type: 'moment',
          title: m.title,
          badge: { text: kpLevels.find(l => l.value === a?.level)?.label || 'Ej bedömd', tone: kpTone(a?.level || '') },
          checklist: (m.children || []).map(c => ({ checked: !!a?.checked?.includes(c.id), title: c.title })),
          comment: a?.comment || undefined,
        });
      }
    }
  }
  return {
    kicker: input.archived ? 'TC BODEN · ELEVHISTORIK' : 'TC BODEN · EXAMENSBEDÖMNING',
    name: input.name,
    subtitle: 'Examen · Operativ och Simulator',
    summary: [
      { text: examOutcomeLabel(p), badge: true, tone: outcomeTone(p.outcome) },
      ...(input.archived ? [{ text: 'Arkiverat vid flytt till Personal' }] : []),
    ],
    blocks,
    footer: 'TC Boden · Examen',
  };
}
const snapshotOf = (p: any) => (p?.templateSnapshot || p?.template_snapshot) as IUTemplate | undefined;
/** The shared base at the top: Obligatoriska ämnen by category, with Nyheter och uppdateringar. */
function baseBlocks(annual: AnnualSnapshot | null | undefined): Block[] {
  const data = normalizeAnnual(annual?.data),
    // Older copies hold only the chef areas, without categories.
    groups = annual?.groups || [{ id: 'chef', title: '', rows: annual?.chefAreas || [] }],
    blocks: Block[] = [
      {
        type: 'heading',
        text: annual?.groups ? 'Obligatoriska ämnen' : annual?.chefTitle || 'Ämnen till chef',
        size: 15,
      },
    ];
  // Nyheter och uppdateringar first; the test results are in the header.
  if (data.news) blocks.push({ type: 'detail', label: 'Nyheter och uppdateringar', text: data.news });
  if (!groups.some(g => g.rows.length)) blocks.push({ type: 'empty', text: 'Inga obligatoriska ämnen.' });
  for (const group of groups) {
    if (group.title && group.rows.length) blocks.push({ type: 'subheading', text: group.title });
    for (const area of group.rows) {
      const a = data.chef[area.id];
      blocks.push({
        type: 'moment',
        compact: true,
        title: area.title,
        badge: { text: iuLabels[a?.level || ''] || 'Ej bedömd', tone: swedishTone(a?.level || '') },
        comment: a?.comment || undefined,
      });
    }
  }
  return blocks;
}
/** Provresultat in the header: percentages only, green when passed and red when failed. */
function examHeaderLines(annual: AnnualSnapshot | null | undefined): HeaderLine[] {
  const data = normalizeAnnual(annual?.data);
  return examKeys.map(k => ({
    label: examLabels[k],
    values: data.exams[k]
      .filter(a => a.result)
      .map(a => ({
        text: formatPercentage(a.result),
        tone: (a.outcome === 'approved' ? 'green' : a.outcome === 'failed' ? 'red' : '') as Tone,
      })),
  }));
}
/** Provresultat in the header, the shared base first, then every assessed scenario of the year. */
function scenarioReport(input: ReportInput): Report {
  const main = input.kind === 'Operativ' ? { ...input.protocol, kind: 'op' } : input.protocol,
    date = String(main.followupDate ?? main.followup_date ?? ''),
    year = date.slice(0, 4);
  // Operativ first, then the scenarios in their order.
  const order = ['op', ...(input.scenarioOrder || [])],
    keyOf = (p: any) => (isOperative(p) ? 'op' : snapshotOf(p)?.scenario?.id || ''),
    protocols = [main, ...(input.companions || [])].sort((a, b) => {
      const ia = order.indexOf(keyOf(a)),
        ib = order.indexOf(keyOf(b));
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
  const annual = (main.annualSnapshot ?? main.annual_snapshot) as AnnualSnapshot | null | undefined,
    headerLines = examHeaderLines(annual),
    blocks: Block[] = baseBlocks(annual);
  for (const p of protocols) {
    if (isOperative(p)) {
      blocks.push(...operativeBlocks(p));
      continue;
    }
    const t = snapshotOf(p)!,
      level = levelAssessed(t),
      answers = p.answers || {},
      rows = (t.simulator || []).flatMap(s => s.rows || []),
      total = rows.reduce((n, row) => n + (Number(row.max) || 0), 0),
      score = rows.reduce((n, row) => n + (Number(answers[row.id]?.score) || 0), 0),
      outcome = p.outcome || '';
    blocks.push({ type: 'heading', text: t.scenario?.title || 'Simulator', size: 15 });
    blocks.push({
      type: 'detail',
      label: 'Datum',
      text: [
        String(p.followupDate ?? p.followup_date ?? ''),
        'Ansvarig: ' + (p.responsible || ''),
        p.detail ? 'Script: ' + p.detail : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    if (!level)
      blocks.push({
        type: 'detail',
        label: 'Poäng',
        text: `${score} / ${total} · Godkäntgräns: ${t.passingScore ?? 0}`,
      });
    blocks.push({
      type: 'badges',
      items: [{ label: 'Bedömning', badge: { text: outcomeLabel(outcome), tone: outcomeTone(outcome) } }],
    });
    if (level) {
      // One overall level per moment, with its delmoment as a checklist.
      for (const section of t.simulator || []) {
        const a = answers[section.id || ''];
        blocks.push({
          type: 'moment',
          title: section.title,
          badge: { text: iuLabels[a?.level || ''] || 'Ej bedömd', tone: swedishTone(a?.level || '') },
          checklist: (section.rows || []).map(row => ({ checked: !!a?.checked?.includes(row.id), title: row.title })),
          comment: a?.comment || undefined,
        });
      }
      continue;
    }
    for (const section of t.simulator || []) {
      blocks.push({ type: 'subheading', text: section.title });
      for (const row of section.rows || []) {
        const a = answers[row.id];
        blocks.push({
          type: 'moment',
          compact: true,
          title: row.title,
          badge: { text: (a?.score == null ? 'Ej bedömd' : String(a.score)) + ' / ' + (row.max ?? 0), tone: '' },
          comment: a?.comment || undefined,
        });
      }
    }
  }
  return {
    headerLines,
    kicker: 'TC BODEN · INDIVIDUELL UPPFÖLJNING',
    name: input.name,
    subtitle: 'Bedömningar · ' + year,
    summary: protocols.map(p => ({
      text:
        (isOperative(p) ? 'Operativ' : snapshotOf(p)?.scenario?.title || 'Simulator') +
        ': ' +
        outcomeLabel(p.outcome || ''),
      badge: true,
      tone: outcomeTone(p.outcome || ''),
    })),
    blocks,
    footer: 'TC Boden · Utskriven ' + stockholmDate(input.printedAt ?? Date.now()),
  };
}
/** Operativ as one of the assessments in a combined protocol, below the shared base. */
function operativeBlocks(p: any): Block[] {
  const t = snapshotOf(p) || ({ op: [], chef: [], simulator: [], passingScore: 0 } as unknown as IUTemplate),
    template = { ...t, op: t.op || [], chef: t.chef || [], simulator: t.simulator || [] },
    answers = p.answers || {},
    outcome = p.outcome || '',
    blocks: Block[] = [{ type: 'heading', text: 'Operativ', size: 15 }];
  blocks.push({
    type: 'detail',
    label: 'Datum',
    text: [String(p.followupDate ?? p.followup_date ?? ''), 'Ansvarig: ' + (p.responsible || '')]
      .filter(Boolean)
      .join(' · '),
  });
  if (p.detail) blocks.push({ type: 'detail', label: 'Operativ sträcka', text: p.detail });
  blocks.push({
    type: 'badges',
    items: [{ label: 'Bedömning', badge: { text: outcomeLabel(outcome), tone: outcomeTone(outcome) } }],
  });
  if (p.summary) blocks.push({ type: 'textbox', title: 'Om passet', text: p.summary });
  for (const group of operationalGroups(operationalWithoutChef(template))) {
    if (!group.rows.length) continue;
    blocks.push({ type: 'subheading', text: group.title });
    for (const area of group.rows) {
      const a = answers[area.id];
      blocks.push({
        type: 'moment',
        compact: true,
        title: area.title,
        badge: { text: iuLabels[a?.level] || 'Ej bedömd', tone: swedishTone(a?.level) },
        comment: a?.comment || undefined,
      });
    }
  }
  return blocks;
}
const isOperative = (p: any) => p?.kind === 'op';
function followupReport(input: ReportInput): Report {
  if (input.kind === 'Simulator' && snapshotOf(input.protocol)?.scenario) return scenarioReport(input);
  // Operativ protocols with the shared base are printed together with the year's scenarios.
  if (input.kind === 'Operativ' && (input.protocol?.annualSnapshot ?? input.protocol?.annual_snapshot))
    return scenarioReport(input);
  const raw = input.protocol || {},
    operational = input.kind === 'Operativ';
  const r = {
    followupDate: raw.followupDate ?? raw.followup_date ?? '',
    responsible: raw.responsible ?? '',
    detail: raw.detail ?? '',
    summary: raw.summary ?? '',
    news: raw.news ?? '',
    localResult: String(raw.localResult ?? raw.local_result ?? ''),
    centralResult: String(raw.centralResult ?? raw.central_result ?? ''),
    outcome: raw.outcome ?? '',
    answers: raw.answers || {},
  };
  const t = (raw.templateSnapshot ||
      raw.template_snapshot || { op: [], chef: [], simulator: [], passingScore: 40 }) as IUTemplate,
    template = { ...t, op: t.op || [], chef: t.chef || [], simulator: t.simulator || [] };
  // New Operativ protocols carry the shared base; older ones have their own chef areas and news.
  const annual = (raw.annualSnapshot ?? raw.annual_snapshot) as AnnualSnapshot | null | undefined,
    base = operational && !!annual;
  const blocks: Block[] = base ? baseBlocks(annual) : [];
  if (r.detail)
    blocks.push({
      type: 'detail',
      label: operational ? 'Operativ sträcka' : 'Script kört vid uppföljningen',
      text: r.detail,
    });
  if (operational) {
    if (r.summary) blocks.push({ type: 'textbox', title: 'Om passet', text: r.summary });
    for (const group of operationalGroups(base ? operationalWithoutChef(template) : template)) {
      blocks.push({ type: 'heading', text: group.title, size: 15 });
      for (const area of group.rows) {
        const a = r.answers[area.id];
        blocks.push({
          type: 'moment',
          compact: true,
          title: area.title,
          badge: { text: iuLabels[a?.level] || 'Ej bedömd', tone: swedishTone(a?.level) },
          comment: a?.comment || undefined,
        });
      }
    }
    if (!base) {
      blocks.push({ type: 'heading', text: 'Nyheter och provresultat', size: 15 });
      if (r.news) blocks.push({ type: 'detail', label: 'Nyheter och uppdateringar', text: r.news });
      if (r.localResult)
        blocks.push({ type: 'detail', label: 'Lokalt provresultat', text: formatPercentage(r.localResult) });
      if (r.centralResult)
        blocks.push({ type: 'detail', label: 'Centralt provresultat', text: formatPercentage(r.centralResult) });
      blocks.push({
        type: 'badges',
        items: [
          {
            label: 'Simulator',
            badge: input.simulator
              ? { text: outcomeLabel(input.simulator.outcome), tone: outcomeTone(input.simulator.outcome) }
              : { text: 'Ej bedömd', tone: '' },
          },
        ],
      });
    }
  } else {
    const rows = template.simulator.flatMap(s => s.rows || []),
      total = rows.reduce((sum, row) => sum + (Number(row.max) || 0), 0),
      score = rows.reduce((sum, row) => sum + (Number(r.answers[row.id]?.score) || 0), 0);
    blocks.push({
      type: 'detail',
      label: 'Poäng',
      text: `${score} / ${total} · Godkäntgräns: ${template.passingScore ?? 40} · Bedömda delmoment: ${rows.filter(row => r.answers[row.id]?.score != null).length} / ${rows.length}`,
    });
    for (const section of template.simulator) {
      blocks.push({ type: 'heading', text: section.title, size: 15 });
      for (const row of section.rows || []) {
        const a = r.answers[row.id];
        blocks.push({
          type: 'moment',
          compact: true,
          title: row.title,
          badge: { text: (a?.score == null ? 'Ej bedömd' : String(a.score)) + ' / ' + (row.max ?? 0), tone: '' },
          comment: a?.comment || undefined,
        });
      }
    }
  }
  return {
    ...(base ? { headerLines: examHeaderLines(annual) } : {}),
    kicker: 'TC BODEN · INDIVIDUELL UPPFÖLJNING',
    name: input.name,
    subtitle:
      (operational
        ? 'Praktisk kontroll'
        : 'Simulator' + ((t as any).scenario?.title ? ' · ' + (t as any).scenario.title : '')) +
      ' · ' +
      r.followupDate,
    summary: [
      { text: 'Ansvarig: ' + r.responsible },
      { text: outcomeLabel(r.outcome), badge: true, tone: outcomeTone(r.outcome) },
    ],
    blocks,
    footer: 'TC Boden · Utskriven ' + stockholmDate(input.printedAt ?? Date.now()),
  };
}
function studentReport(input: ReportInput): Report {
  const p = input.protocol || {},
    items: any[] = p.items || [],
    comments: any[] = p.comments || [],
    archived = input.archived,
    blocks: Block[] = [];
  const kpSource = input.kp || p.kp;
  if (kpSource)
    blocks.push({
      type: 'badges',
      items: (['KP1', 'KP2'] as const).map(kind => {
        const saved = kpSource[kind];
        if (saved && typeof saved === 'object' && 'template' in saved)
          return { label: kind, badge: { text: kpOutcomeLabel(saved), tone: outcomeTone(kpOutcomeClass(saved)) } };
        const status = typeof saved === 'string' ? saved : 'none',
          text =
            status === 'approved'
              ? 'Godkänd'
              : status === 'remark' || status === 'requires_completion'
                ? 'Komplettering krävs'
                : status === 'started'
                  ? 'Ej beslutad'
                  : 'Ej bedömd';
        return {
          label: kind,
          badge: { text, tone: text === 'Godkänd' ? 'green' : text === 'Komplettering krävs' ? 'red' : '' },
        };
      }),
    });
  if (input.supervisors?.length) {
    const today = stockholmDate(input.printedAt ?? Date.now()),
      periods = supervisorPeriods(input.supervisors, input.supervisors[0].studentId);
    if (periods.length)
      blocks.push({
        type: 'lines',
        title: 'Handledare',
        lines: periods.map(
          s =>
            (s.from > today ? 'Kommande: ' : '') +
            s.supervisorName +
            ' · ' +
            s.from +
            (s.from > today ? '' : ' – ' + (!s.to || s.to >= today ? 'pågående' : s.to)),
        ),
      });
  }
  const categories = [...new Set(['System E2', 'System M', 'Övrigt', ...items.map(i => i.category).filter(Boolean)])];
  categories.forEach((category, index) => {
    const rows = items.filter(i => (i.category || 'Övrigt') === category);
    if (!rows.length && index > 2) return;
    blocks.push({ type: 'heading', text: category, pageBreak: index > 0 });
    if (!rows.length) {
      blocks.push({ type: 'empty', text: 'Inga moment.' });
      return;
    }
    for (const i of rows) {
      const a = i.assessment,
        level = a?.level || '',
        logs = comments.filter(c => Number(c.itemId ?? c.item_id) === Number(i.id));
      blocks.push({
        type: 'moment',
        title: i.title,
        badge: { text: level || 'Ej bedömd', tone: swedishTone(level) },
        meta: level
          ? 'Bedömd av ' +
            (a.updatedByName || a.updated_by || '') +
            ' · ' +
            stockholmTime(Number(a.updatedAt ?? a.updated_at))
          : undefined,
        comments: logs.map(c => ({
          author: c.authorName || c.author_email || '',
          time: stockholmTime(Number(c.createdAt ?? c.created_at)),
          body: c.body || '',
        })),
      });
    }
  });
  const counts = {
    green: items.filter(i => i.assessment?.level === 'Grön').length,
    yellow: items.filter(i => i.assessment?.level === 'Gul').length,
    red: items.filter(i => i.assessment?.level === 'Röd').length,
  };
  return archived
    ? {
        kicker: 'TC BODEN · ELEVHISTORIK',
        name: input.name,
        subtitle: 'Elevbedömning · ' + stockholmDate(archived.eventAt),
        summary: [
          { text: 'Sparat vid flytt till Personal' },
          ...(archived.authorName ? [{ text: 'Av: ' + archived.authorName }] : []),
        ],
        blocks,
        footer: 'TC Boden · Elevhistorik',
      }
    : {
        kicker: 'TC BODEN · BEDÖMNINGSSTÖD',
        name: input.name,
        subtitle: 'Bedömningsunderlag · ' + stockholmDate(input.printedAt ?? Date.now()),
        summary: [
          { text: items.length + ' moment' },
          { text: `Grön ${counts.green} · Gul ${counts.yellow} · Röd ${counts.red}` },
        ],
        blocks,
        footer: 'TC Boden · Bedömningsstöd',
      };
}
export function buildReport(input: ReportInput): Report {
  if (input.kind === 'KP1' || input.kind === 'KP2') return kpReport(input);
  if (input.kind === 'Examen') return examReport(input);
  if (input.kind === 'Operativ' || input.kind === 'Simulator') return followupReport(input);
  return studentReport(input);
}

const toneStyle: Record<Tone, { fill: string | null; stroke: string; color: string }> = {
  green: { fill: '#dff2e4', stroke: '#8cbd9b', color: '#23623c' },
  yellow: { fill: '#fff0c8', stroke: '#d8b45c', color: '#795700' },
  red: { fill: '#fce4df', stroke: '#d8978c', color: '#982519' },
  '': { fill: null, stroke: '#777777', color: TEXT },
};

export function renderReport(report: Report, title = report.name) {
  return new Promise<Buffer>((resolve, reject) => {
    const margin = 15 * mm,
      doc = new PDFDocument({
        size: 'A4',
        margins: { top: margin, bottom: margin, left: margin, right: margin },
        info: { Title: title, Author: 'TC Boden' },
      }),
      chunks: Buffer[] = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      const left = margin,
        width = doc.page.width - 2 * margin,
        bottom = () => doc.page.height - margin,
        top = margin,
        pageHeight = doc.page.height - 2 * margin;
      const font = (bold: boolean, size: number) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      const textHeight = (text: string, w: number, bold: boolean, size: number) => {
        font(bold, size);
        return doc.heightOfString(text || ' ', { width: w, lineGap: 1 });
      };
      const write = (
        text: string,
        x: number,
        y: number,
        w: number,
        bold: boolean,
        size: number,
        color = TEXT,
        align: 'left' | 'right' | 'center' = 'left',
      ) => {
        font(bold, size).fillColor(color);
        doc.text(text || ' ', x, y, { width: w, align, lineGap: 1, lineBreak: true });
        return textHeight(text, w, bold, size);
      };
      const ensure = (height: number) => {
        if (doc.y + height > bottom() && doc.y > top + 1) {
          doc.addPage();
          doc.y = top;
        }
      };
      const badgeSize = (b: Badge) => {
        font(true, 9);
        return { w: Math.min(doc.widthOfString(b.text) + 6 * mm, width * 0.45), h: 7.5 * mm };
      };
      const drawBadge = (b: Badge, x: number, y: number) => {
        const s = badgeSize(b),
          st = toneStyle[b.tone];
        doc
          .save()
          .lineWidth(0.75)
          .roundedRect(x, y, s.w, s.h, 1.6 * mm);
        if (st.fill) doc.fillColor(st.fill).strokeColor(st.stroke).fillAndStroke();
        else doc.strokeColor(st.stroke).stroke();
        doc.restore();
        font(true, 9).fillColor(st.color);
        doc.text(b.text, x, y + (s.h - doc.currentLineHeight()) / 2 + 0.5, {
          width: s.w,
          align: 'center',
          lineBreak: false,
        });
        return s;
      };
      const rule = (y: number, color: string, w = 1) => {
        doc
          .save()
          .moveTo(left, y)
          .lineTo(left + width, y)
          .lineWidth(w)
          .strokeColor(color)
          .stroke()
          .restore();
      };
      const flow = (text: string, bold: boolean, size: number, color = TEXT, x = left, w = width) => {
        font(bold, size).fillColor(color);
        doc.text(text || ' ', x, doc.y, { width: w, lineGap: 1 });
      };

      // Header (.printhead)
      const leftW = width * (report.headerLines?.length ? 0.45 : 0.6),
        rightW = width - leftW - 8 * mm;
      let y = top;
      font(true, 9);
      doc.fillColor(RED).text(report.kicker, left, y, { width: leftW, characterSpacing: 0.5 });
      y += textHeight(report.kicker, leftW, true, 9) + 2 * mm;
      y += write(report.name, left, y, leftW, true, 23) + 1.5 * mm;
      y += write(report.subtitle, left, y, leftW, false, 10, MUTED);
      let ry = top;
      for (const item of report.summary) {
        if (item.badge) {
          const s = badgeSize({ text: item.text, tone: item.tone || '' });
          drawBadge({ text: item.text, tone: item.tone || '' }, left + width - s.w, ry);
          ry += s.h + 2 * mm;
        } else ry += write(item.text, left + width - rightW, ry, rightW, false, 10, TEXT, 'right') + 2 * mm;
      }
      // Provresultat: small, percentages only, green when passed and red when failed, left of the scenario results.
      let ey = top;
      if (report.headerLines?.length) {
        const ex = left + leftW + 4 * mm,
          ew = 50 * mm;
        font(true, 7.5).fillColor(MUTED);
        doc.text('PROVRESULTAT', ex, ey, { width: ew, characterSpacing: 0.4 });
        ey += doc.currentLineHeight() + 1.5 * mm;
        for (const line of report.headerLines) {
          font(true, 8.5).fillColor(TEXT);
          doc.text(line.label + ': ', ex, ey, { width: ew, continued: true });
          if (!line.values.length) {
            font(false, 8.5).fillColor('#777777');
            doc.text('–', { continued: false });
          } else
            line.values.forEach((v, i) => {
              font(true, 8.5).fillColor(toneStyle[v.tone].color === '#111111' ? MUTED : toneStyle[v.tone].color);
              doc.text(v.text + (i < line.values.length - 1 ? '  ' : ''), { continued: i < line.values.length - 1 });
            });
          ey += doc.currentLineHeight() + 1.2 * mm;
        }
      }
      y = Math.max(y, ry, ey) + 5 * mm;
      rule(y, RED, 2);
      doc.y = y + 7 * mm;

      let firstHeading = true;
      for (const b of report.blocks) {
        if (b.type === 'heading') {
          const size = b.size ?? 17;
          if (b.pageBreak && !firstHeading) {
            doc.addPage();
            doc.y = top;
          } else {
            ensure(textHeight(b.text, width, true, size) + 3 * mm + 20 * mm);
            if (doc.y > top + 1 && doc.y < bottom()) doc.y += 3 * mm;
          }
          firstHeading = false;
          write(b.text, left, doc.y, width, true, size, RED);
          doc.y += 1 * mm;
          rule(doc.y, '#aaaaaa');
          doc.y += (size >= 15 ? 4 : 3) * mm;
          continue;
        }
        if (b.type === 'subheading') {
          ensure(textHeight(b.text, width, true, 12) + 15 * mm);
          doc.y += 1 * mm;
          write(b.text, left, doc.y, width, true, 12);
          doc.y += 2 * mm;
          continue;
        }
        if (b.type === 'empty') {
          ensure(8 * mm);
          flow(b.text, false, 10, '#777777');
          doc.y += 2 * mm;
          continue;
        }
        if (b.type === 'detail') {
          const text = b.label + ': ' + b.text;
          ensure(Math.min(textHeight(text, width, false, 10), pageHeight / 3));
          font(true, 10).fillColor(TEXT);
          doc.text(b.label + ': ', left, doc.y, { width, continued: true, lineGap: 1 });
          font(false, 10);
          doc.text(b.text, { lineGap: 1 });
          doc.y += 3 * mm;
          continue;
        }
        if (b.type === 'badges') {
          ensure(10 * mm);
          const y0 = doc.y;
          let x = left;
          for (const item of b.items) {
            font(true, 10).fillColor(TEXT);
            const label = item.label + ':',
              lw = doc.widthOfString(label) + 2 * mm;
            doc.text(label, x, y0 + (7.5 * mm - doc.currentLineHeight()) / 2, { lineBreak: false });
            const s = drawBadge(item.badge, x + lw, y0);
            x += lw + s.w + 8 * mm;
          }
          doc.y = y0 + 7.5 * mm + 5 * mm;
          continue;
        }
        if (b.type === 'textbox' || b.type === 'lines') {
          const pad = 4 * mm,
            inner = width - 2 * pad,
            body = b.type === 'textbox' ? b.text : b.lines.join('\n'),
            h = pad + textHeight(b.title, inner, true, 12) + 2 * mm + textHeight(body, inner, false, 10) + pad;
          if (h <= pageHeight) {
            ensure(h);
            const y0 = doc.y;
            doc
              .save()
              .lineWidth(0.75)
              .roundedRect(left, y0, width, h, 2 * mm)
              .strokeColor('#bbbbbb')
              .stroke()
              .restore();
            let yy = y0 + pad;
            yy += write(b.title, left + pad, yy, inner, true, 12) + 2 * mm;
            write(body, left + pad, yy, inner, false, 10);
            doc.y = y0 + h + 4 * mm;
          } else {
            write(b.title, left, doc.y, width, true, 12);
            doc.y += 2 * mm;
            flow(body, false, 10);
            doc.y += 4 * mm;
          }
          continue;
        }
        if (b.type === 'table') {
          const pad = 2.6 * mm,
            cols = b.widths.map(w => w * width),
            rowHeight = (cells: string[], bold: boolean) =>
              Math.max(...cells.map((c, i) => textHeight(c, cols[i] - 2 * pad, bold, 9.5))) + 2 * pad;
          const drawRow = (cells: string[], bold: boolean) => {
            const h = rowHeight(cells, bold);
            ensure(h);
            const y0 = doc.y;
            let x = left;
            cells.forEach((c, i) => {
              write(c, x + pad, y0 + pad, cols[i] - 2 * pad, bold, 9.5);
              x += cols[i];
            });
            rule(y0 + h, '#e4e4e4', 0.75);
            doc.y = y0 + h;
          };
          drawRow(b.headers, true);
          for (const row of b.rows) drawRow(row, false);
          if (!b.rows.length) {
            ensure(10 * mm);
            flow('Inga loggar.', false, 9.5, '#777777', left + pad, width - 2 * pad);
          }
          doc.y += 6 * mm;
          continue;
        }
        if (b.type === 'moment') {
          const pad = (b.compact ? 3 : 4) * mm,
            inner = width - 2 * pad,
            bs = badgeSize(b.badge),
            titleW = inner - bs.w - 6 * mm,
            titleSize = b.compact ? 10 : 12;
          const titleH = Math.max(textHeight(b.title, titleW, true, titleSize), bs.h),
            box = 3.2 * mm;
          const parts: number[] = [titleH];
          if (b.meta) parts.push(2 * mm + textHeight(b.meta, inner, false, 9));
          const checklistH = (b.checklist || []).map(
            c => Math.max(textHeight(c.title, inner - box - 2.5 * mm, false, 10), box) + 1.2 * mm,
          );
          if (checklistH.length) parts.push(2.5 * mm + checklistH.reduce((s, v) => s + v, 0));
          const commentText = b.comment ? 'Kommentar: ' + b.comment : '';
          if (commentText) parts.push(3 * mm + 2 * mm + textHeight(commentText, inner, false, 9));
          const commentsH = (b.comments || []).map(
            c =>
              textHeight(c.author + ' · ' + c.time, inner, false, 9) +
              1 * mm +
              textHeight(c.body, inner, false, 10) +
              3 * mm,
          );
          if (commentsH.length)
            parts.push(
              3 * mm +
                2 * mm +
                textHeight('Kommentarer', inner, true, 9) +
                2 * mm +
                commentsH.reduce((s, v) => s + v, 0),
            );
          const h = pad * 2 + parts.reduce((s, v) => s + v, 0),
            boxed = h <= pageHeight;
          if (boxed) ensure(h);
          else {
            doc.addPage();
            doc.y = top;
          }
          const y0 = doc.y;
          if (boxed)
            doc
              .save()
              .lineWidth(0.75)
              .roundedRect(left, y0, width, h, 2 * mm)
              .strokeColor('#bbbbbb')
              .stroke()
              .restore();
          const x = left + pad;
          let yy = y0 + pad;
          const th = textHeight(b.title, titleW, true, titleSize);
          write(b.title, x, yy + Math.max(0, (titleH - th) / 2), titleW, true, titleSize);
          drawBadge(b.badge, x + inner - bs.w, yy + (titleH - bs.h) / 2);
          yy += titleH;
          if (!boxed) {
            doc.y = yy;
          }
          if (b.meta) {
            yy += 2 * mm;
            yy += write(b.meta, x, yy, inner, false, 9, '#555555');
          }
          if (b.checklist?.length) {
            yy += 2.5 * mm;
            b.checklist.forEach((c, i) => {
              if (!boxed && yy + checklistH[i] > bottom()) {
                doc.addPage();
                yy = top;
              }
              doc
                .save()
                .lineWidth(0.75)
                .rect(x, yy + 0.9, box, box)
                .strokeColor('#333333')
                .stroke();
              if (c.checked)
                doc
                  .moveTo(x + 0.7 * mm, yy + 0.9 + box * 0.55)
                  .lineTo(x + box * 0.42, yy + 0.9 + box - 0.7 * mm)
                  .lineTo(x + box - 0.6 * mm, yy + 0.9 + 0.6 * mm)
                  .lineWidth(1.1)
                  .strokeColor('#111111')
                  .stroke();
              doc.restore();
              write(c.title, x + box + 2.5 * mm, yy, inner - box - 2.5 * mm, false, 10);
              yy += checklistH[i];
            });
          }
          if (commentText) {
            yy += 3 * mm;
            doc
              .save()
              .moveTo(x, yy)
              .lineTo(x + inner, yy)
              .lineWidth(0.75)
              .strokeColor('#dddddd')
              .stroke()
              .restore();
            yy += 2 * mm;
            if (boxed) {
              font(true, 9).fillColor(TEXT);
              doc.text('Kommentar: ', x, yy, { width: inner, continued: true, lineGap: 1 });
              font(false, 9);
              doc.text(b.comment!, { lineGap: 1 });
              yy += textHeight(commentText, inner, false, 9);
            } else {
              doc.y = yy;
              flow(commentText, false, 9, TEXT, x, inner);
              yy = doc.y;
            }
          }
          if (b.comments?.length) {
            yy += 3 * mm;
            doc
              .save()
              .moveTo(x, yy)
              .lineTo(x + inner, yy)
              .lineWidth(0.75)
              .strokeColor('#dddddd')
              .stroke()
              .restore();
            yy += 2 * mm;
            yy += write('Kommentarer', x, yy, inner, true, 9) + 2 * mm;
            b.comments.forEach((c, i) => {
              if (!boxed && yy + commentsH[i] > bottom()) {
                doc.addPage();
                yy = top;
              }
              font(true, 9).fillColor(TEXT);
              doc.text(c.author, x, yy, { width: inner, continued: true, lineGap: 1 });
              font(false, 9);
              doc.text(' · ' + c.time, { lineGap: 1 });
              yy += textHeight(c.author + ' · ' + c.time, inner, false, 9) + 1 * mm;
              yy += write(c.body, x, yy, inner, false, 10) + 3 * mm;
            });
          }
          doc.y = boxed ? y0 + h + (b.compact ? 2.5 : 4) * mm : yy + 4 * mm;
          continue;
        }
      }
      // Footer (.personnelprintfooter)
      ensure(14 * mm);
      doc.y += 8 * mm;
      rule(doc.y, '#cccccc', 0.75);
      doc.y += 2 * mm;
      write(report.footer, left, doc.y, width, false, 8, '#666666');
      doc.end();
    } catch (e) {
      doc.destroy();
      reject(e);
    }
  });
}

export function reportPdf(input: ReportInput) {
  const report = buildReport(input);
  return renderReport(report, reportFileBase(input.name, reportFileType(input), reportDate(input)));
}
