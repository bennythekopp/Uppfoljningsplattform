import 'server-only';
import { db } from './database';
import { loadIUTemplate, loadScenarios } from './iu-data';
import {
  mandatoryAreas,
  mandatoryGroups,
  legacyTemplate,
  normalizeAnnual,
  scenarioIdOf,
  scenarioTemplate,
  type AnnualSnapshot,
  type IUTemplate,
} from './iu-types';
type Connection = typeof db;
/** Current template for a new protocol of this kind, or null when the scenario no longer exists. */
export async function followupTemplate(connection: Connection, kind: string): Promise<IUTemplate | null> {
  const template = await loadIUTemplate(connection);
  if (kind === 'op') return template;
  if (kind === 'simulator') return legacyTemplate(template);
  const id = scenarioIdOf(kind),
    scenario = (await loadScenarios(connection)).find(s => s.id === id);
  return scenario ? scenarioTemplate(template, scenario) : null;
}
export async function loadAnnual(connection: Connection, personId: string, year: string) {
  const row = await connection
    .prepare('SELECT data,revision FROM personnel_annual_reviews WHERE personnel_id=? AND year=?')
    .bind(personId, year)
    .first<{ data: unknown; revision: number }>();
  return { data: normalizeAnnual(row?.data), revision: Number(row?.revision || 0) };
}
/** The shared part as it is when a scenario protocol is saved; prints and backups use this copy. */
export async function annualSnapshot(connection: Connection, personId: string, year: string): Promise<AnnualSnapshot> {
  const [{ data }, template] = await Promise.all([loadAnnual(connection, personId, year), loadIUTemplate(connection)]);
  return {
    year,
    data,
    chefAreas: mandatoryAreas(template),
    chefTitle: 'Obligatoriska ämnen',
    groups: mandatoryGroups(template).map(g => ({ id: g.id, title: g.title, rows: g.rows })),
  };
}
