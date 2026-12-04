export type DocumentPageSettings = {
  paper: 'A2' | 'A3' | 'A4' | 'A5';
  orientation: 'portrait' | 'landscape';
  top: number;
  right: number;
  bottom: number;
  left: number;
  guides: boolean;
  header: string;
  footer: string;
  pageNumbers: boolean;
};
export const defaultPageSettings: DocumentPageSettings = {
  paper: 'A4',
  orientation: 'portrait',
  top: 20,
  right: 20,
  bottom: 20,
  left: 20,
  guides: false,
  header: '',
  footer: '',
  pageNumbers: false,
};
export function pageSettings(value: unknown): DocumentPageSettings {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const result = {
    ...defaultPageSettings,
    paper: (['A2', 'A3', 'A4', 'A5'] as const).find(p => p === v.paper) || 'A4',
    orientation: v.orientation === 'landscape' ? ('landscape' as const) : ('portrait' as const),
    guides: false,
  };
  for (const key of ['top', 'right', 'bottom', 'left'] as const)
    if (typeof v[key] === 'number' && Number.isFinite(v[key])) result[key] = Math.min(60, Math.max(0, v[key]));
  return {
    ...result,
    header: typeof v.header === 'string' ? v.header.slice(0, 300) : '',
    footer: typeof v.footer === 'string' ? v.footer.slice(0, 300) : '',
    pageNumbers: v.pageNumbers === true,
  };
}
export function pageGeometry(s: DocumentPageSettings) {
  const sizes = { A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210] };
  const [w, h] = sizes[s.paper];
  const width = s.orientation === 'landscape' ? h : w,
    height = s.orientation === 'landscape' ? w : h;
  return {
    width,
    height,
    contentWidth: width - s.left - s.right,
    contentHeight: height - Math.max(s.top, s.header ? 15 : 0) - Math.max(s.bottom, s.footer || s.pageNumbers ? 15 : 0),
  };
}
