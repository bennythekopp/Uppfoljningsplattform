import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import * as Y from 'yjs';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
} from 'docx';
import { baseTour, cellKey, personPeriodFor, pairedPlanningStyle, planningTourStyle } from '../../app/planning-types';
import { tourLabel, yearDays, isoWeek, addDays } from '../../app/grundschema-types';
import { operationalRows } from '../../app/planning-operational-types';
import { pageSettings, pageGeometry } from '../../app/document-page-settings';
export type BackupBlock = {
  title?: string;
  text: string;
  color?: string;
  image?: Buffer;
  imageWidth?: number;
  imageAlign?: string;
};
export function readable(value: any, depth = 0): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return String(value);
  return Object.entries(value)
    .filter(([key]) => !['state', 'password_hash', 'password_salt', 'token_hash'].includes(key))
    .map(
      ([key, v]) => key + ': ' + (v && typeof v === 'object' ? '\n' + readable(v, depth + 1) : readable(v, depth + 1)),
    )
    .join('\n');
}
export function decodeDocument(state: string) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, Buffer.from(state, 'base64'));
    const tabs = doc.getArray<any>('tabs').toArray();
    return {
      meta: doc.getMap('meta').toJSON(),
      tabs: tabs.length
        ? tabs.map(t => ({ ...t, json: yXmlFragmentToProsemirrorJSON(doc.getXmlFragment('tab-' + t.id)) }))
        : [{ title: 'Anteckningar', json: yXmlFragmentToProsemirrorJSON(doc.getXmlFragment('notes')) }],
    };
  } finally {
    doc.destroy();
  }
}
function nodeText(node: any): string {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'image') return '[Bild]';
  const content = (node.content || []).map(nodeText).join(['paragraph', 'heading'].includes(node.type) ? '' : '\n');
  return node.type === 'taskItem' ? (node.attrs?.checked ? '[x] ' : '[ ] ') + content : content;
}
export async function wordFromState(state: string) {
  const decoded = decodeDocument(state);
  const inline = (n: any): any[] => {
    if (n.type === 'image') {
      const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(n.attrs?.src || '');
      return m
        ? [
            new ImageRun({
              type: m[1] === 'png' ? 'png' : 'jpg',
              data: Buffer.from(m[2], 'base64'),
              transformation: {
                width: Math.min(600, Number(n.attrs?.width) || 240),
                height: Math.round(
                  (Math.min(600, Number(n.attrs?.width) || 240) *
                    (Number(n.attrs?.height) || Number(n.attrs?.width) || 240)) /
                    (Number(n.attrs?.width) || 240),
                ),
              },
            }),
          ]
        : [new TextRun('[Bild: ' + String(n.attrs?.src || '') + ']')];
    }
    if (n.type === 'hardBreak') return [new TextRun({ text: '', break: 1 })];
    if (n.type === 'text') {
      const marks = n.marks || [],
        style = marks.find((m: any) => m.type === 'textStyle')?.attrs || {};
      return [
        new TextRun({
          text: n.text || '',
          bold: marks.some((m: any) => m.type === 'bold'),
          italics: marks.some((m: any) => m.type === 'italic'),
          underline: marks.some((m: any) => m.type === 'underline') ? {} : undefined,
          font: style.fontFamily || 'Arial',
          color: /^#[a-f0-9]{6}$/i.test(style.color || '') ? style.color.slice(1) : undefined,
          size: style.fontSize ? Math.max(12, Math.min(144, parseFloat(style.fontSize) * 2)) : 22,
        }),
      ];
    }
    return (n.content || []).flatMap(inline);
  };
  const blocks = (nodes: any[]): any[] =>
    nodes.flatMap((n: any): any[] =>
      n.type === 'table'
        ? [
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: (n.content || []).map(
                (row: any) =>
                  new TableRow({
                    children: (row.content || []).map(
                      (cell: any) =>
                        new TableCell({ children: blocks(cell.content || []), columnSpan: cell.attrs?.colspan || 1 }),
                    ),
                  }),
              ),
            }),
          ]
        : ['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem'].includes(n.type)
          ? [new Paragraph({ text: nodeText(n) })]
          : [
              new Paragraph({
                children: inline(n),
                alignment:
                  n.type === 'image'
                    ? n.attrs?.align === 'right'
                      ? 'right'
                      : n.attrs?.align === 'center'
                        ? 'center'
                        : 'left'
                    : undefined,
                heading: n.type === 'heading' ? HeadingLevel.HEADING_2 : undefined,
                keepNext: n.type === 'heading',
                spacing: { after: 120 },
              }),
            ],
    );
  const settings = pageSettings(decoded.meta.pageSettings),
    geometry = pageGeometry(settings);
  return Packer.toBuffer(
    new Document({
      creator: 'TC Boden',
      sections: [
        {
          properties: {
            page: {
              size: { width: Math.round(geometry.width * 56.693), height: Math.round(geometry.height * 56.693) },
              margin: Object.fromEntries(
                ['top', 'right', 'bottom', 'left'].map(key => [key, Math.round(settings[key as 'top'] * 56.693)]),
              ),
            },
          },
          children: decoded.tabs.flatMap(t => blocks(t.json.content || [])),
        },
      ],
    }),
  );
}
export async function pdf(title: string, blocks: BackupBlock[], settingsValue?: unknown) {
  return new Promise<Buffer>((resolve, reject) => {
    const settings = pageSettings(settingsValue),
      pt = 72 / 25.4,
      doc = new PDFDocument({
        size: settings.paper,
        layout: settings.orientation,
        margins: {
          top: settings.top * pt,
          bottom: settings.bottom * pt,
          left: settings.left * pt,
          right: settings.right * pt,
        },
        info: { Title: title, Author: 'TC Boden' },
      }),
      chunks: Buffer[] = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      const width = doc.page.width - doc.page.margins.left - doc.page.margins.right,
        bottom = () => doc.page.height - doc.page.margins.bottom,
        available = bottom() - doc.page.margins.top;
      if (title) {
        doc.font('Helvetica-Bold').fontSize(17).fillColor('#222222').text(title);
        doc.moveDown();
      }
      for (const b of blocks) {
        if (b.image) {
          const img = (doc as typeof doc & { openImage(data: Buffer): { height: number; width: number } }).openImage(
              b.image,
            ),
            height = Math.min(
              (img.height * Math.min(width, b.imageWidth ? b.imageWidth * 0.75 : width)) / img.width,
              available - 16,
            ),
            w = (img.width * height) / img.height;
          if (doc.y + height > bottom()) doc.addPage();
          const y = doc.y;
          doc.image(
            b.image,
            doc.page.margins.left +
              (b.imageAlign === 'right' ? width - w : b.imageAlign === 'center' ? (width - w) / 2 : 0),
            y,
            { width: w, height },
          );
          doc.y = y + height + 12;
          continue;
        }
        const heading = b.title || '',
          text = b.text || ' ',
          measure = (font: number) => {
            doc.font('Helvetica').fontSize(font);
            return (
              doc.heightOfString(text, { width }) +
              (heading
                ? Math.max(
                    20,
                    doc
                      .font('Helvetica-Bold')
                      .fontSize(font + 1)
                      .heightOfString(heading, { width }) + 8,
                  )
                : 0) +
              14
            );
          };
        let font = 10,
          height = measure(font);
        while (height > available && font > 0.5) {
          font -= 0.5;
          height = measure(font);
        }
        // Keep each assessment moment intact, including long comments.
        if (height > available)
          throw Error('Ett moment är för stort för en PDF-sida. Originalinnehållet finns i JSON-kopian.');
        if (doc.y + height > bottom() && doc.y > doc.page.margins.top) doc.addPage();
        if (heading) {
          doc
            .font('Helvetica-Bold')
            .fontSize(font + 1)
            .fillColor(b.color || '#222222')
            .text(heading);
          doc.moveDown(0.4);
        }
        doc.font('Helvetica').fontSize(font).fillColor('#222222').text(text);
        doc.moveDown();
      }
      doc.end();
    } catch (e) {
      doc.destroy();
      reject(e);
    }
  });
}
export function documentBlocks(state: string): BackupBlock[] {
  const d = decodeDocument(state);
  const blocks: BackupBlock[] = [];
  const walk = (n: any) => {
    if (n.type === 'image') {
      const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(n.attrs?.src || '');
      blocks.push(
        m
          ? {
              text: '',
              image: Buffer.from(m[2], 'base64'),
              imageWidth: Number(n.attrs?.width) || undefined,
              imageAlign: n.attrs?.align,
            }
          : { text: '[Bild: ' + String(n.attrs?.src || '') + ']' },
      );
      return;
    }
    if ((n.content || []).some((c: any) => c.type === 'image')) {
      for (const c of n.content) walk(c);
      return;
    }
    blocks.push({
      title: n.type === 'heading' ? nodeText(n) : undefined,
      text: n.type === 'heading' ? '' : nodeText(n),
    });
  };
  for (const t of d.tabs) for (const n of t.json.content || []) walk(n);
  return blocks;
}
export async function planningExcel(data: any, year: number) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TC Boden';
  const sheet = workbook.addWorksheet('Planering ' + year);
  const versions = data.columnVersions || [],
    latest = new Map<string, any>();
  for (const v of versions.filter((v: any) => v.from_year <= year).sort((a: any, b: any) => a.from_year - b.from_year))
    latest.set(v.column_id, v);
  const columns = versions.length
      ? [...latest.values()]
          .filter(v => !v.deleted_at)
          .sort((a, b) => a.position - b.position)
          .map(v => ({ ...v, id: v.column_id, userEmail: v.user_email }))
      : data.columns || [],
    headers = [
      'Datum',
      'Dag',
      ...columns.flatMap((c: any) => (c.kind === 'person' ? [c.title + ' – Tur', c.title + ' – Uppgift'] : [c.title])),
    ];
  sheet.addRow(headers);
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];
  sheet.columns = headers.map((h, i) => ({ width: i < 2 ? 12 : h.endsWith(' – Tur') ? 10 : 26 }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF292929' } };
  const cells = new Map<string, string>(
    (data.cells || []).map((c: any) => [cellKey(c.day, c.columnId, c.field), c.value]),
  );
  const weekday = new Intl.DateTimeFormat('sv-SE', { weekday: 'short', timeZone: 'UTC' });
  for (const day of yearDays(year)) {
    const values: any[] = [day, weekday.format(new Date(day + 'T12:00:00Z'))],
      styles: any[] = [];
    for (const c of columns) {
      if (c.kind === 'person') {
        const code = cells.get(cellKey(day, c.id, 'tour')) ?? baseTour(data.periods || [], c, day, data.memberships),
          period = personPeriodFor(data.periods || [], c, day, data.memberships),
          paired = pairedPlanningStyle(cells.get(cellKey(day, c.id, 'color')) || '', code, period);
        values.push(tourLabel(period?.config || { tours: [] }, code), cells.get(cellKey(day, c.id, 'task')) || '');
        styles.push(paired || planningTourStyle(code, period), paired);
      } else {
        values.push(cells.get(cellKey(day, c.id, 'shared')) || '');
        styles.push(pairedPlanningStyle(cells.get(cellKey(day, c.id, 'color')) || '', ''));
      }
    }
    const row = sheet.addRow(values);
    row.alignment = { vertical: 'top', wrapText: true };
    styles.forEach((style, i) => {
      if (style?.backgroundColor) {
        const cell = row.getCell(i + 3);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + style.backgroundColor.slice(1) } };
        if (/^#[a-f0-9]{6}$/i.test(style.color || '')) cell.font = { color: { argb: 'FF' + style.color.slice(1) } };
      }
    });
    if (isoWeek(day) !== isoWeek(addDays(day, -1)))
      row.border = { top: { style: 'thin', color: { argb: 'FF999999' } } };
  }
  const ops = workbook.addWorksheet('Operativa pass');
  ops.addRow(['Person', ...Array.from({ length: 12 }, (_, i) => i + 1), '6 mån', 'Status']);
  if (data.operational?.config)
    for (const r of operationalRows(data, year, new Date().toISOString().slice(0, 10)))
      ops.addRow([
        r.column.title,
        ...r.months.map(m => m.count),
        r.total,
        r.missing ? r.missing + ' saknas' : r.risk ? 'Risk' : 'Uppfyllt',
      ]);
  const meta = workbook.addWorksheet('Exportinformation');
  meta.addRows([
    ['Exporterad', new Date().toISOString()],
    ['Innehåll', 'Godkända turer och uppgifter; väntande ändringsförslag ingår i separat JSON-kopia.'],
    ['Nattpass', 'Varje datum visar sin sparade tur. Excelkopian ändrar inte hemsidans data.'],
  ]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
