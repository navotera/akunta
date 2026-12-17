/**
 * Lightweight HTML preview of a report PDF.
 *
 * The PDF is laid out once by jsPDF + autotable. While that happens every drawing command
 * (text, line, rectangle) is recorded; this module replays the recorded commands as one
 * SVG per page. Because positions, sizes, colours and page breaks come from the same layout
 * pass as the real PDF, the preview matches the downloaded file without a second layout
 * implementation and without producing or loading an actual PDF.
 */

export type PreviewOp =
  | {
      page: number;
      type: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string | null;
      stroke: string | null;
      lineWidth: number;
    }
  | {
      page: number;
      type: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      lineWidth: number;
    }
  | {
      page: number;
      type: 'text';
      x: number;
      y: number;
      text: string;
      /** Font size in pt, as in the PDF. */
      fontSize: number;
      bold: boolean;
      italic: boolean;
      color: string;
      anchor: 'start' | 'middle' | 'end';
    };

const PT_TO_MM = 25.4 / 72;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const n = (value: number): string => String(Math.round(value * 1000) / 1000);

function renderOp(op: PreviewOp): string {
  if (op.type === 'rect') {
    const fill = op.fill ? `fill="${op.fill}"` : 'fill="none"';
    const stroke = op.stroke
      ? `stroke="${op.stroke}" stroke-width="${n(op.lineWidth)}"`
      : 'stroke="none"';
    return `<rect x="${n(op.x)}" y="${n(op.y)}" width="${n(op.w)}" height="${n(op.h)}" ${fill} ${stroke}/>`;
  }
  if (op.type === 'line') {
    return `<line x1="${n(op.x1)}" y1="${n(op.y1)}" x2="${n(op.x2)}" y2="${n(op.y2)}" stroke="${op.stroke}" stroke-width="${n(op.lineWidth)}"/>`;
  }
  const weight = op.bold ? ' font-weight="700"' : '';
  const style = op.italic ? ' font-style="italic"' : '';
  const anchor = op.anchor === 'start' ? '' : ` text-anchor="${op.anchor}"`;
  return `<text x="${n(op.x)}" y="${n(op.y)}" font-size="${n(op.fontSize * PT_TO_MM)}"${weight}${style}${anchor} fill="${op.color}">${escapeXml(op.text)}</text>`;
}

function previewMaxWidth(pageWidth: number, pageHeight: number): number {
  return pageWidth > pageHeight ? 1120 : 794;
}

/**
 * The page SVGs only. Sized inline, so swapping just the body of an already-loaded preview
 * (see `renderPreviewHtml`) is enough, even when the orientation changes.
 */
export function renderPreviewBody(
  ops: PreviewOp[],
  pageCount: number,
  pageWidth: number,
  pageHeight: number,
): string {
  const maxWidth = previewMaxWidth(pageWidth, pageHeight);
  const pages: string[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const body = ops
      .filter((op) => op.page === page)
      .map(renderOp)
      .join('');
    pages.push(
      `<svg class="page" style="max-width:${maxWidth}px" viewBox="0 0 ${n(pageWidth)} ${n(pageHeight)}" role="img" aria-label="Halaman ${page} dari ${pageCount}"><rect width="${n(pageWidth)}" height="${n(pageHeight)}" fill="#fff"/>${body}</svg>`,
    );
  }
  return pages.join('');
}

/** A self-contained HTML document (no scripts) showing every page of the report. */
export function renderPreviewHtml(
  ops: PreviewOp[],
  pageCount: number,
  pageWidth: number,
  pageHeight: number,
): string {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html,body{margin:0}
body{background:#e5e7eb;padding:16px 12px;font-family:Helvetica,Arial,"Liberation Sans",sans-serif}
.page{display:block;width:100%;height:auto;margin:0 auto 14px;box-shadow:0 1px 4px rgba(0,0,0,.25)}
text{font-family:Helvetica,Arial,"Liberation Sans",sans-serif;white-space:pre}
</style></head><body>${renderPreviewBody(ops, pageCount, pageWidth, pageHeight)}</body></html>`;
}
