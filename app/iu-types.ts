export type IUKind = 'op' | 'simulator';
export type IUMoment = {
  hidden?: boolean;
  id: string;
  kind: IUKind;
  section: string;
  title: string;
  description: string;
  maxScore: number | null;
  position: number;
  simulatorGroupId?: string | null;
  operationalCategoryId?: string | null;
};
export type IUSimulatorGroup = {
  hidden?: boolean;
  id: string;
  title: string;
  description: string;
  position: number;
  scenarioId?: string | null;
  children: IUMoment[];
};
export type ScenarioAssessment = 'score' | 'level';
export const scenarioAssessmentLabels: Record<ScenarioAssessment, string> = {
  score: 'Poäng per delmoment',
  level: 'Utan anmärkning, Anmärkning finns eller Komplettering krävs',
};
/** Level-assessed scenarios grade each moment as a whole; its sub-moments are a checklist. */
export const levelAssessed = (template: IUTemplate | undefined) => template?.scenario?.assessment === 'level';
export type IUScenario = {
  id: string;
  title: string;
  description: string;
  passingScore: number;
  position: number;
  /** 'score': points per sub-moment. 'level': Utan anmärkning / Anmärkning finns / Komplettering krävs per moment. */
  assessment?: ScenarioAssessment;
  /** Hidden scenarios are not offered when a new assessment is made. */
  hidden?: boolean;
};
export type IUOperationalCategory = { id: string; title: string; position: number };
export type IUArea = { id: string; title: string; description: string; categoryId?: string | null };
export type IUSimRow = IUArea & { max: number };
export type IUTemplate = {
  hiddenMomentIds?: string[];
  hiddenSimulatorGroupIds?: string[];
  op: IUArea[];
  chef: IUArea[];
  simulator: { id?: string; title: string; description?: string; scenarioId?: string | null; rows: IUSimRow[] }[];
  passingScore: number;
  operationalCategories?: IUOperationalCategory[];
  scenarios?: IUScenario[];
  /** The Operativ scenario is hidden from new assessments. */
  operativeHidden?: boolean;
  scenario?: { id: string; title: string; assessment?: ScenarioAssessment };
};
export function buildIUTemplate(
  moments: IUMoment[],
  groups?: IUSimulatorGroup[],
  categories?: IUOperationalCategory[],
  scenarios?: IUScenario[],
): IUTemplate {
  const result: IUTemplate = {
    op: [],
    chef: [],
    simulator: [],
    passingScore: 40,
    operationalCategories: categories || [],
    hiddenMomentIds: moments.filter(m => m.hidden).map(m => m.id),
    hiddenSimulatorGroupIds: groups?.filter(g => g.hidden).map(g => g.id) || [],
    ...(scenarios ? { scenarios } : {}),
  };
  for (const moment of moments.filter(m => !m.hidden)) {
    const row = { id: moment.id, title: moment.title, description: moment.description };
    if (moment.kind === 'op')
      result[categories ? 'op' : moment.section === 'chef' ? 'chef' : 'op'].push({
        ...row,
        categoryId: moment.operationalCategoryId || null,
      });
    else if (!groups) {
      let section = result.simulator.find(s => s.title === moment.section);
      if (!section) {
        section = { title: moment.section, rows: [] };
        result.simulator.push(section);
      }
      section.rows.push({ ...row, max: moment.maxScore ?? 0 });
    }
  }
  if (groups)
    result.simulator = groups
      .filter(group => !group.hidden && group.children.length)
      .map(group => ({
        id: group.id,
        title: group.title,
        description: group.description,
        scenarioId: group.scenarioId ?? null,
        rows: group.children.map(child => ({
          id: child.id,
          title: child.title,
          description: child.description,
          max: child.maxScore ?? 0,
        })),
      }));
  return result;
}

export function groupOperationalAreas(areas: IUArea[], categories: IUOperationalCategory[] = []) {
  const known = new Set(categories.map(category => category.id));
  return [
    {
      id: 'uncategorized',
      title: 'Utan kategori',
      rows: areas.filter(area => !area.categoryId || !known.has(area.categoryId)),
    },
    ...categories.map(category => ({
      id: category.id,
      title: category.title,
      rows: areas.filter(area => area.categoryId === category.id),
    })),
  ].filter(group => group.rows.length);
}

// Legacy snapshots retain their original two areas; current templates use regular categories.
export function operationalGroups(template: IUTemplate) {
  if (!template.operationalCategories)
    return [
      { id: 'legacy-op', title: 'Bedömningsområden', rows: template.op },
      { id: 'legacy-chef', title: 'Ämnen till chef', rows: template.chef },
    ].filter(group => group.rows.length);
  return groupOperationalAreas([...template.op, ...template.chef], template.operationalCategories);
}

export function visibleIUTemplate(snapshot: IUTemplate, current: IUTemplate): IUTemplate {
  const hidden = new Set(current.hiddenMomentIds || []),
    groups = new Set(current.hiddenSimulatorGroupIds || []);
  return {
    ...snapshot,
    op: snapshot.op.filter(m => !hidden.has(m.id)),
    chef: snapshot.chef.filter(m => !hidden.has(m.id)),
    simulator: snapshot.simulator
      .filter(g => !g.id || !groups.has(g.id))
      .map(g => ({ ...g, rows: g.rows.filter(m => !hidden.has(m.id)) }))
      .filter(g => g.rows.length),
  };
}

/* Individuell uppföljning från 2027: ett simulatorprotokoll per scenario (kind 'scenario:<id>')
   och en gemensam årlig del med områden till chef, nyheter och prov. */
export const IU_SCENARIO_YEAR = '2027';
export const CHEF_CATEGORY_ID = 'op-category-chef';
/** From 2027 a person is complete when every visible scenario is approved (before that: Operativ and Simulator). */
export function scenarioModelActive(year: string) {
  return year >= IU_SCENARIO_YEAR || process.env.NEXT_PUBLIC_IU_2027_PREVIEW === '1';
}
export const scenarioKind = (id: string) => 'scenario:' + id;
export const scenarioIdOf = (kind: string) => (kind.startsWith('scenario:') ? kind.slice(9) : null);
export const isScenarioKind = (kind: string) => /^scenario:[A-Za-z0-9_-]{1,80}$/.test(kind);
export const validFollowupKind = (kind: unknown): kind is string =>
  kind === 'op' || kind === 'simulator' || (typeof kind === 'string' && isScenarioKind(kind));
/** The template frozen into one scenario protocol: only that scenario's moments and its own pass mark. */
export function scenarioTemplate(template: IUTemplate, scenario: IUScenario): IUTemplate {
  return {
    ...template,
    op: [],
    chef: [],
    simulator: template.simulator.filter(s => s.scenarioId === scenario.id),
    passingScore: scenario.passingScore,
    scenarios: undefined,
    scenario: { id: scenario.id, title: scenario.title, assessment: scenario.assessment || 'score' },
  };
}
/** Områden till chef: the operational areas in the chef category (or the legacy chef section). */
export function chefAreas(template: IUTemplate): IUArea[] {
  if (!template.operationalCategories) return template.chef;
  return [...template.op, ...template.chef].filter(area => area.categoryId === CHEF_CATEGORY_ID);
}
/** The heading of the chef areas, as the category is named under Bedömningsunderlag. */
export function chefTitle(template: IUTemplate) {
  return template.operationalCategories?.find(c => c.id === CHEF_CATEGORY_ID)?.title || 'Ämnen till chef';
}
/** Obligatoriska ämnen: Ämnen till chef (with news and test results), the shared base of all staff assessments.
    The other operational categories belong to the Operativ scenario. */
export function mandatoryGroups(template: IUTemplate) {
  return [{ id: CHEF_CATEGORY_ID, title: chefTitle(template), rows: chefAreas(template) }];
}
export function mandatoryAreas(template: IUTemplate): IUArea[] {
  return mandatoryGroups(template).flatMap(g => g.rows);
}
/** Operativ without the chef areas: those, news and test results are the shared base of every assessment. */
export function operationalWithoutChef(template: IUTemplate): IUTemplate {
  if (!template.operationalCategories) return { ...template, chef: [] };
  return { ...template, op: template.op.filter(a => a.categoryId !== CHEF_CATEGORY_ID), chef: [] };
}
export const examKeys = ['systemH', 'systemM', 'local'] as const;
export type ExamKey = (typeof examKeys)[number];
export const examLabels: Record<ExamKey, string> = { systemH: 'System H', systemM: 'System M', local: 'Lokalt' };
export type ExamAttempt = { id: string; date?: string; result: string; outcome: '' | 'approved' | 'failed' };
export type AnnualData = {
  chef: Record<string, { level?: string; comment?: string }>;
  news: string;
  exams: Record<ExamKey, ExamAttempt[]>;
};
export type AnnualSnapshot = {
  year: string;
  data: AnnualData;
  /** Every mandatory subject (Obligatoriska ämnen); older copies hold only the chef areas. */
  chefAreas: IUArea[];
  chefTitle?: string;
  /** The subjects grouped by category, as under Bedömningsunderlag. */
  groups?: { id: string; title: string; rows: IUArea[] }[];
};
export const emptyAnnual = (): AnnualData => ({ chef: {}, news: '', exams: { systemH: [], systemM: [], local: [] } });
export function normalizeAnnual(value: any): AnnualData {
  const base = emptyAnnual();
  if (!value || typeof value !== 'object') return base;
  return {
    chef: value.chef && typeof value.chef === 'object' && !Array.isArray(value.chef) ? value.chef : {},
    news: typeof value.news === 'string' ? value.news : '',
    exams: Object.fromEntries(
      examKeys.map(k => [k, Array.isArray(value.exams?.[k]) ? value.exams[k] : []]),
    ) as AnnualData['exams'],
  };
}
/** Before 2027 the single simulator form keeps showing only the original (first) scenario's moments. */
export function legacyTemplate(template: IUTemplate): IUTemplate {
  const first = template.scenarios?.[0]?.id;
  if (!first) return template;
  return { ...template, simulator: template.simulator.filter(s => !s.scenarioId || s.scenarioId === first) };
}
