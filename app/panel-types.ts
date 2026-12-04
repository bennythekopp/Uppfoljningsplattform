import { fetchJson } from './request-json';
export type PanelView =
  | 'overview'
  | 'tasks'
  | 'notices'
  | 'introduction'
  | 'reminders'
  | 'notes'
  | 'grundschema'
  | 'planning';
export const panelViews: { id: PanelView; label: string }[] = (
  [
    { id: 'overview', label: 'Översikt' },
    { id: 'grundschema', label: 'Grundschema' },
    { id: 'planning', label: 'Planering' },
    { id: 'notices', label: 'Anslagstavla' },
    { id: 'notes', label: 'Anteckningar' },
    { id: 'tasks', label: 'Att göra' },
    { id: 'introduction', label: 'Introduktion' },
    { id: 'reminders', label: 'Påminnelser' },
  ] satisfies { id: PanelView; label: string }[]
).sort(
  (a, b) =>
    (a.id === 'overview' ? -2 : a.id === 'planning' ? -1 : 0) -
      (b.id === 'overview' ? -2 : b.id === 'planning' ? -1 : 0) || a.label.localeCompare(b.label, 'sv'),
);
export type ModuleKind =
  | 'notices'
  | 'tasks'
  | 'introduction'
  | 'reminders'
  | 'favorites'
  | 'shortcuts'
  | 'notes'
  | 'grundschema'
  | 'planning';
export const moduleNames: Record<ModuleKind, string> = {
  notices: 'Anslagstavla',
  tasks: 'Att göra',
  introduction: 'Introduktion för nya instruktörer',
  reminders: 'Påminnelser',
  favorites: 'Mina favoriter',
  shortcuts: 'Mina snabbåtgärder',
  notes: 'Anteckningar',
  grundschema: 'Grundschema',
  planning: 'Planering',
};
export type PanelModule = { id: string; kind: ModuleKind; x: number; y: number; w: number; h: number };
export const defaultModules: PanelModule[] = [
  { id: 'notices', kind: 'notices', x: 0, y: 0, w: 8, h: 4 },
  { id: 'reminders', kind: 'reminders', x: 8, y: 0, w: 4, h: 4 },
  { id: 'tasks', kind: 'tasks', x: 0, y: 4, w: 4, h: 5 },
  { id: 'notes', kind: 'notes', x: 4, y: 4, w: 4, h: 9 },
  { id: 'favorites', kind: 'favorites', x: 8, y: 4, w: 4, h: 4 },
  { id: 'introduction', kind: 'introduction', x: 0, y: 9, w: 4, h: 4 },
  { id: 'shortcuts', kind: 'shortcuts', x: 8, y: 8, w: 4, h: 5 },
  { id: 'grundschema', kind: 'grundschema', x: 0, y: 13, w: 12, h: 3 },
  { id: 'planning', kind: 'planning', x: 0, y: 16, w: 12, h: 5 },
];
export type PanelItem = {
  id: string;
  kind: 'task' | 'notice' | 'introduction' | 'reminder';
  data: {
    title: string;
    body?: string;
    due?: string;
    assignee?: string;
    done?: boolean;
    completedAt?: number | null;
    priority?: string;
    important?: boolean;
  };
  revision: number;
  updatedAt: number;
  updatedBy: string;
  ownerEmail: string | null;
};
/** documentId only exists on legacy favorites for the removed document module; those are hidden. */
export type Favorite = { id: string; title: string; documentId?: string; view?: PanelView };
export type Preferences = {
  layout?: PanelModule[];
  favorites?: Favorite[];
  shortcuts?: string[];
  introduction?: Record<string, boolean>;
  orders?: Partial<Record<ModuleKind, string[]>>;
};
export type PanelData = {
  allowedModules?: ModuleKind[];
  items: PanelItem[];
  preferences: Preferences;
  preferenceRevision: number;
  reads: { noticeId: string; userEmail: string }[];
  users: { email: string; name: string }[];
};
export async function panelRequest(url: string, method = 'GET', body?: unknown) {
  return fetchJson(url, {
    method,
    cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
}
export const panelDate = (value: number | string) =>
  new Date(value).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short', timeStyle: 'short' });
