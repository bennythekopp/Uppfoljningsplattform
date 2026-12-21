import 'server-only';
import { ordered } from './ordering';
import { hiddenMomentIds, withMomentVisibility } from './moment-visibility';
import { db } from './database';
import {
  buildIUTemplate,
  type IUMoment,
  type IUOperationalCategory,
  type IUScenario,
  type IUSimulatorGroup,
} from './iu-types';
export async function loadIUMoments(connection = db) {
  const { results } = await connection
    .prepare(
      'SELECT id,kind,section,title,description,max_score AS maxScore,position,simulator_group_id AS simulatorGroupId,operational_category_id AS operationalCategoryId FROM iu_moments WHERE deleted_at IS NULL ORDER BY position,id',
    )
    .all<IUMoment>();
  const op = results.filter(m => m.kind === 'op'),
    groups = [...new Set(op.map(m => m.operationalCategoryId || 'uncategorized'))];
  const sorted = [];
  for (const id of groups)
    sorted.push(
      ...(await ordered(
        'iu-moments:' + id,
        op.filter(m => (m.operationalCategoryId || 'uncategorized') === id),
        connection,
      )),
    );
  return withMomentVisibility('iu-op', [...sorted, ...results.filter(m => m.kind === 'simulator')], connection);
}
export async function loadSimulatorGroups(moments?: IUMoment[], connection = db) {
  const rows = moments || (await loadIUMoments(connection));
  const { results } = await connection
    .prepare(
      'SELECT id,title,description,position,scenario_id AS "scenarioId" FROM iu_simulator_groups WHERE deleted_at IS NULL ORDER BY position,id',
    )
    .all<Omit<IUSimulatorGroup, 'children'>>();
  return withMomentVisibility(
    'iu-simulator',
    await ordered(
      'iu-simulator-groups',
      results.map(group => ({
        ...group,
        children: rows.filter(row => row.kind === 'simulator' && row.simulatorGroupId === group.id),
      })),
      connection,
    ),
    connection,
  );
}
export async function loadOperationalCategories(connection = db) {
  const { results } = await connection
    .prepare('SELECT id,title,position FROM iu_operational_categories ORDER BY position,id')
    .all<IUOperationalCategory>();
  return ordered('iu-categories', results, connection);
}
export async function loadScenarios(connection = db, includeDeleted = false) {
  const { results } = await connection
    .prepare(
      'SELECT id,title,description,passing_score AS passingScore,assessment,position FROM iu_scenarios' +
        (includeDeleted ? '' : ' WHERE deleted_at IS NULL') +
        ' ORDER BY position,id',
    )
    .all<IUScenario>();
  return withMomentVisibility(
    'iu-scenario',
    results.map(s => ({ ...s, passingScore: Number(s.passingScore), position: Number(s.position) })),
    connection,
  );
}
/** Operativ is listed with the scenarios and can be hidden like them (hidden_moments 'iu-scenario', id 'op'). */
export async function operativeHidden(connection = db) {
  return (await hiddenMomentIds('iu-scenario', connection)).has('op');
}
export async function loadIUTemplate(connection = db) {
  const moments = await loadIUMoments(connection);
  return {
    ...buildIUTemplate(
      moments,
      await loadSimulatorGroups(moments, connection),
      await loadOperationalCategories(connection),
      await loadScenarios(connection),
    ),
    operativeHidden: await operativeHidden(connection),
  };
}
