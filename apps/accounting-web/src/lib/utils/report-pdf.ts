import type { jsPDF } from 'jspdf';
import type { PdfTable, ReportPdfSpec } from '$lib/components/reporting/pdf-spec.js';
import { formatDateTime } from '$lib/utils/date.js';
import { renderPreviewBody, renderPreviewHtml, type PreviewOp } from '$lib/utils/report-preview.js';

export interface ReportPdfOptions {
  /** Company address from the Entity Profile, printed under the workspace name. */
  showAddress: boolean;
  showGeneratedAt: boolean;
  showGeneratedBy: boolean;
  showPageNumbers: boolean;
  /** Free text printed at the bottom of every page. Empty = no footnote. */
  footnote: string;
  landscape: boolean;
}

export const DEFAULT_REPORT_PDF_OPTIONS: ReportPdfOptions = {
  showAddress: true,
  showGeneratedAt: true,
  showGeneratedBy: false,
  showPageNumbers: true,
  footnote: '',
  landscape: false,
};

export interface ReportPdfContext {
  /** Printed as the header of every page. */
  workspaceName: string;
  /** Entity Profile company address; may contain line breaks. */
  workspaceAddress?: string | null;
  generatedBy?: string | null;
  generatedAt?: Date;
}

const MARGIN_X = 14;
const MARGIN_TOP = 12;
const FOOTER_FONT = 8;
const LINE = 4.2;
/** Header spacing is 40% roomier than the first draft (6 / 4.6 mm line pitch, 3 mm gap). */
const SPACING = 1.4;
const HEADER_GAP = 3 * SPACING;
/** Space between two tables of the same report, in mm. */
const TABLE_GAP = 6;
const PT_TO_MM = 25.4 / 72;
/** Space between the difference amount and its "(percent)" in the PDF, in mm. */
const PERCENT_GAP = 2;
/** Soft tones for the percent change next to a difference (same family as the on-screen tables). */
const SOFT_GREEN: [number, number, number] = [91, 159, 120];
const SOFT_RED: [number, number, number] = [201, 132, 129];
const GREY: [number, number, number] = [140, 146, 156];
const ADDRESS_FONT = 9;
const MAX_ADDRESS_LINES = 4;
/** Space taken by the thin rule under the letterhead. */
const RULE_PITCH = 3 * SPACING;

function headerPitch(fontSize: number): number {
  return (fontSize >= 12 ? 6 : LINE + 0.4) * SPACING;
}

/** Code point -> Latin-1 safe replacement for characters the built-in PDF fonts cannot draw. */
const REPLACEMENTS: Record<number, string> = {
  0x00a0: ' ',
  0x2007: ' ',
  0x202f: ' ',
  0x2013: '-',
  0x2014: '-',
  0x2212: '-',
  0x2018: "'",
  0x2019: "'",
  0x201c: '"',
  0x201d: '"',
  0x2026: '...',
};

/** The built-in PDF fonts only cover Latin-1: normalise anything else so text never garbles. */
function safe(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    const replacement = REPLACEMENTS[code];
    if (replacement !== undefined) out += replacement;
    else if (
      code === 0x09 ||
      code === 0x0a ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa1 && code <= 0xff)
    )
      out += ch;
    else out += '?';
  }
  return out;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace'
  );
}

export function reportPdfFilename(spec: ReportPdfSpec, ctx: ReportPdfContext): string {
  return `${slug(ctx.workspaceName)}-${spec.filenameBase}.pdf`;
}

type Rgb = string;
type JsPdfDoc = jsPDF;

/**
 * Record every text / line / rectangle jsPDF (and autotable) draws, with the graphics state at
 * the time of the call, so the same layout can be replayed as an HTML preview.
 */
function attachRecorder(doc: JsPdfDoc, ops: PreviewOp[]): void {
  const target = doc as unknown as Record<string, unknown>;
  const k = doc.internal.scaleFactor;
  const page = () => doc.getCurrentPageInfo().pageNumber;
  const originalText = doc.text.bind(doc) as unknown as (...args: unknown[]) => unknown;
  const originalRect = doc.rect.bind(doc) as unknown as (...args: unknown[]) => unknown;
  const originalLine = doc.line.bind(doc) as unknown as (...args: unknown[]) => unknown;

  target.text = (value: string | string[], x: number, y: number, ...rest: unknown[]) => {
    const options = (rest[0] ?? {}) as { align?: string };
    const lines = Array.isArray(value) ? value : [value];
    const lineHeight = (doc.getFontSize() * doc.getLineHeightFactor()) / k;
    const style = doc.getFont().fontStyle;
    const anchor =
      options.align === 'center' ? 'middle' : options.align === 'right' ? 'end' : 'start';
    lines.forEach((text, i) => {
      if (text === '' || text == null) return;
      ops.push({
        page: page(),
        type: 'text',
        x,
        y: y + i * lineHeight,
        text: String(text),
        fontSize: doc.getFontSize(),
        bold: style.includes('bold'),
        italic: style.includes('italic'),
        color: doc.getTextColor() as Rgb,
        anchor,
      });
    });
    return originalText(value, x, y, ...rest);
  };

  target.rect = (x: number, y: number, w: number, h: number, style?: string | null) => {
    const mode = (style ?? 'S').toUpperCase();
    const fill = mode.includes('F') || mode === 'B' ? (doc.getFillColor() as Rgb) : null;
    const stroke =
      mode.includes('S') || mode.includes('D') || mode === 'B' ? (doc.getDrawColor() as Rgb) : null;
    ops.push({
      page: page(),
      type: 'rect',
      x,
      y,
      w,
      h,
      fill,
      stroke,
      lineWidth: doc.getLineWidth(),
    });
    return originalRect(x, y, w, h, style);
  };

  target.line = (x1: number, y1: number, x2: number, y2: number, ...rest: unknown[]) => {
    ops.push({
      page: page(),
      type: 'line',
      x1,
      y1,
      x2,
      y2,
      stroke: doc.getDrawColor() as Rgb,
      lineWidth: doc.getLineWidth(),
    });
    return originalLine(x1, y1, x2, y2, ...rest);
  };
}

/**
 * Build the PDF for a report. jsPDF is imported lazily so it only loads when a user
 * actually downloads a report.
 */
export async function buildReportPdf(
  spec: ReportPdfSpec,
  options: ReportPdfOptions,
  ctx: ReportPdfContext,
  /** When given, every drawing command is recorded here for the HTML preview. */
  recorder?: PreviewOp[],
) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({
    orientation: options.landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  if (recorder) attachRecorder(doc, recorder);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN_X * 2;

  // ---- header block (repeated on every page) -------------------------------------------
  // Letterhead (workspace name + optional address, centred) closed by a thin rule, then the
  // centred report title, range and details.
  type HeaderLine =
    | { rule: true }
    | { rule?: false; text: string; size: number; bold?: boolean; gray?: boolean };
  const addressText = options.showAddress ? safe((ctx.workspaceAddress ?? '').trim()) : '';
  doc.setFontSize(ADDRESS_FONT);
  const addressLines = addressText
    ? (doc.splitTextToSize(addressText, contentWidth * 0.8) as string[])
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, MAX_ADDRESS_LINES)
    : [];
  const headerLines: HeaderLine[] = [
    { text: safe(ctx.workspaceName), size: 15, bold: true },
    ...addressLines.map((text) => ({ text, size: ADDRESS_FONT, gray: true })),
    { rule: true },
    { text: safe(spec.title), size: 12, bold: true },
    { text: safe(spec.rangeText), size: 9 },
    ...(spec.details ?? []).map((text) => ({ text: safe(text), size: 9 })),
  ];
  const headerHeight = headerLines.reduce(
    (h, l) => h + (l.rule ? RULE_PITCH : headerPitch(l.size)),
    0,
  );
  const headerBottom = MARGIN_TOP + headerHeight;

  // ---- footer block ---------------------------------------------------------------------
  doc.setFontSize(FOOTER_FONT);
  const footnoteLines = options.footnote.trim()
    ? (doc.splitTextToSize(safe(options.footnote.trim()), contentWidth) as string[])
    : [];
  const generatedParts: string[] = [];
  if (options.showGeneratedAt) {
    generatedParts.push(
      `Dibuat pada ${formatDateTime((ctx.generatedAt ?? new Date()).toISOString())}`,
    );
  }
  if (options.showGeneratedBy && ctx.generatedBy) generatedParts.push(`oleh ${ctx.generatedBy}`);
  const generatedText = safe(generatedParts.join(' '));
  // The book code (BI / BF) is always printed, first, with no explanation.
  const footerLineCount =
    1 + footnoteLines.length + (generatedText || options.showPageNumbers ? 1 : 0);
  const footerHeight = footerLineCount * LINE + 3;

  const tables: PdfTable[] = [spec, ...(spec.extraTables ?? [])];
  let startY = headerBottom + HEADER_GAP;
  tables.forEach((table, index) => {
    const columnStyles: Record<
      number,
      { cellWidth?: number; halign?: 'left' | 'right' | 'center' }
    > = {};
    table.columns.forEach((c, i) => {
      columnStyles[i] = { halign: c.align ?? 'left' };
      if (c.width) columnStyles[i].cellWidth = c.width;
    });

    const kinds = table.rows.map((r) => r.kind ?? 'normal');
    const deltaParts = new Map<unknown, { amount: string; percent: string | null }>();
    const columnCount = table.columns.length;

    autoTable(doc, {
      startY,
      // An extra table that does not fit in the space left starts on a new page.
      pageBreak: index === 0 ? 'auto' : 'avoid',
      margin: {
        top: headerBottom + HEADER_GAP,
        left: MARGIN_X,
        right: MARGIN_X,
        bottom: footerHeight + 8,
      },
      theme: 'grid',
      head: [
        ...(table.heading ? [[{ content: safe(table.heading), colSpan: columnCount }]] : []),
        table.columns.map((c) => safe(c.header)),
      ],
      body: table.rows.map((r) =>
        r.kind === 'section'
          ? [{ content: safe(r.cells[0] ?? ''), colSpan: columnCount }]
          : r.cells.map(safe),
      ),
      columnStyles,
      styles: {
        fontSize: table.compact ? 6 : 8,
        cellPadding: table.compact ? 1 : 1.6,
        lineColor: [210, 214, 220],
        lineWidth: 0.1,
      },
      headStyles: { fillColor: [241, 243, 246], textColor: [60, 64, 72], fontStyle: 'bold' },
      didDrawCell: (data) => {
        const parts = data.section === 'body' ? deltaParts.get(data.cell) : undefined;
        if (!parts) return;
        const kind = kinds[data.row.index];
        const size = data.cell.styles.fontSize;
        const right = data.cell.x + data.cell.width - data.cell.padding('right');
        const baseline = data.cell.y + data.cell.height / 2 + size * PT_TO_MM * 0.35;
        let x = right;
        if (parts.percent) {
          const text = `(${parts.percent})`;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(size * 0.85);
          const [r, g, b] = parts.percent.startsWith('+')
            ? SOFT_GREEN
            : /^-\d/.test(parts.percent)
              ? SOFT_RED
              : GREY;
          doc.setTextColor(r, g, b);
          doc.text(text, right, baseline, { align: 'right' });
          x = right - doc.getTextWidth(text) - PERCENT_GAP;
        }
        const bold = kind === 'subtotal' || kind === 'total';
        doc.setFont('helvetica', bold ? 'bold' : kind === 'note' ? 'italic' : 'normal');
        doc.setFontSize(size);
        if (kind === 'note') doc.setTextColor(100, 106, 116);
        else doc.setTextColor(25, 28, 34);
        doc.text(parts.amount, x, baseline, { align: 'right' });
      },
      didParseCell: (data) => {
        const column = table.columns[data.column.index];
        if (data.section === 'head') {
          data.cell.styles.halign = column?.align ?? 'left';
          if (column?.tone === 'current') {
            data.cell.styles.fillColor = [232, 246, 236];
            data.cell.styles.textColor = [22, 101, 52];
          }
          return;
        }
        if (data.section !== 'body') return;
        const kind = kinds[data.row.index];
        if (kind !== 'section' && column?.tone === 'muted') {
          data.cell.styles.textColor = [140, 146, 156];
        } else if (kind !== 'section' && column?.tone === 'delta') {
          // "amount (percent)" is drawn by hand in didDrawCell so the percent can have its own,
          // softer colour. Blank the cell text so autotable draws nothing itself.
          const raw = String(data.cell.raw ?? '');
          const match = /^(.*) \(([+-]?[\d.,]+%)\)$/.exec(raw);
          deltaParts.set(data.cell, {
            amount: match ? match[1] : raw,
            percent: match ? match[2] : null,
          });
          data.cell.text = [''];
        }
        if (kind === 'section') {
          data.cell.styles.fillColor = [241, 243, 246];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.halign = 'left';
        } else if (kind === 'subtotal') {
          data.cell.styles.fontStyle = 'bold';
        } else if (kind === 'total') {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [248, 249, 251];
        } else if (kind === 'note') {
          data.cell.styles.fontStyle = 'italic';
          data.cell.styles.textColor = [100, 106, 116];
        }
      },
    });
    startY =
      (doc as JsPdfDoc & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + TABLE_GAP;
  });

  // ---- header and footer on every page ------------------------------------------------
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);

    let y = MARGIN_TOP;
    for (const line of headerLines) {
      if (line.rule) {
        doc.setDrawColor(190, 195, 203);
        doc.setLineWidth(0.2);
        doc.line(MARGIN_X, y + 0.8, pageWidth - MARGIN_X, y + 0.8);
        y += RULE_PITCH;
        continue;
      }
      doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
      doc.setFontSize(line.size);
      if (line.gray) doc.setTextColor(90, 96, 106);
      else doc.setTextColor(25, 28, 34);
      y += headerPitch(line.size);
      doc.text(line.text, pageWidth / 2, y - 1.6, { align: 'center' });
    }

    let fy = pageHeight - 8 - footerHeight + 4;
    doc.setDrawColor(210, 214, 220);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, fy - 3.5, pageWidth - MARGIN_X, fy - 3.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(FOOTER_FONT);
    doc.setTextColor(90, 96, 106);
    doc.text(safe(spec.bookCode), MARGIN_X, fy);
    fy += LINE;
    for (const text of footnoteLines) {
      doc.text(text, MARGIN_X, fy);
      fy += LINE;
    }
    if (generatedText) doc.text(generatedText, MARGIN_X, fy);
    if (options.showPageNumbers) {
      doc.text(`Halaman ${page} dari ${pages}`, pageWidth - MARGIN_X, fy, { align: 'right' });
    }
  }

  return doc;
}

/**
 * HTML preview of the report. Produced by the same layout pass as the PDF (see
 * `report-preview.ts`), but without generating or loading a PDF file.
 */
export async function buildReportPreview(
  spec: ReportPdfSpec,
  options: ReportPdfOptions,
  ctx: ReportPdfContext,
): Promise<{ html: string; body: string; pages: number }> {
  const ops: PreviewOp[] = [];
  const doc = await buildReportPdf(spec, options, ctx, ops);
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  return {
    html: renderPreviewHtml(ops, pages, width, height),
    body: renderPreviewBody(ops, pages, width, height),
    pages,
  };
}
