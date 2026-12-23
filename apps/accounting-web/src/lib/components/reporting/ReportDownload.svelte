<script lang="ts">
  import { Download } from '@lucide/svelte';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import { toast } from '$lib/stores/toast.svelte.js';
  import { canExportReportPdf } from '$lib/stores/permissions.svelte.js';
  import { reportDisplay } from '$lib/stores/report-display.svelte.js';
  import {
    DEFAULT_REPORT_PDF_OPTIONS,
    type ReportPdfContext,
    type ReportPdfOptions,
  } from '$lib/utils/report-pdf.js';
  import ReportPdfDialog from './ReportPdfDialog.svelte';
  import DownloadFormatModal, { type DownloadFormat } from './DownloadFormatModal.svelte';
  import type { PdfBuildOptions, ReportPdfSpec } from './pdf-spec.js';

  interface Props {
    title: string;
    description?: string;
    disabled?: boolean;
    /** See ReportShell for the meaning of undefined and null. */
    pdf?: ((opts: PdfBuildOptions) => ReportPdfSpec | Promise<ReportPdfSpec>) | null;
    pdfCompareAvailable?: boolean;
    pdfCompareInitial?: boolean;
    excel?: (() => Promise<void>) | null;
  }

  let {
    title,
    description = 'Pilih format file untuk laporan yang sedang tampil.',
    disabled = false,
    pdf,
    pdfCompareAvailable = false,
    pdfCompareInitial = false,
    excel,
  }: Props = $props();

  // One Download button: it opens the PDF/Excel picker; PDF then opens the PDF dialog.
  const downloadReady = $derived(Boolean(pdf) || Boolean(excel));
  let pickerOpen = $state(false);
  const unavailable = $derived({
    ...(pdf === undefined
      ? { pdf: 'Belum tersedia untuk laporan ini' }
      : !canExportReportPdf()
        ? { pdf: 'Perlu izin Unduh PDF' }
        : !pdf
          ? { pdf: 'Laporan belum dimuat' }
          : {}),
    ...(excel === undefined
      ? { xlsx: 'Belum tersedia untuk laporan ini' }
      : !excel
        ? { xlsx: 'Laporan belum dimuat' }
        : {}),
  });

  async function pickFormat(format: DownloadFormat) {
    if (format === 'xlsx') {
      await excel?.();
      toast.success('Excel diunduh.');
      return;
    }
    // Close the picker first so only the PDF dialog is open.
    pickerOpen = false;
    await openPdf();
  }

  const OPTIONS_KEY = 'akunta.report-pdf.options.';

  // Snapshot taken when the dialog opens: the preview always matches the report as it was then.
  let pdfSession = $state<{
    build: (opts: PdfBuildOptions) => ReportPdfSpec | Promise<ReportPdfSpec>;
    thousandsInitial: boolean;
    ctx: ReportPdfContext;
    initial: ReportPdfOptions;
    compareAvailable: boolean;
    compareInitial: boolean;
  } | null>(null);

  function storageKey(): string {
    return `${OPTIONS_KEY}${tenant.id ?? 'default'}`;
  }

  /** Remembered per workspace. Orientation is not remembered: it follows the report. */
  function loadOptions(): ReportPdfOptions {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey()) ?? 'null') as Partial<
        Omit<ReportPdfOptions, 'landscape'>
      > | null;
      if (saved && typeof saved === 'object') {
        return {
          showAddress: saved.showAddress ?? DEFAULT_REPORT_PDF_OPTIONS.showAddress,
          showGeneratedAt: saved.showGeneratedAt ?? DEFAULT_REPORT_PDF_OPTIONS.showGeneratedAt,
          showGeneratedBy: saved.showGeneratedBy ?? DEFAULT_REPORT_PDF_OPTIONS.showGeneratedBy,
          showPageNumbers: saved.showPageNumbers ?? DEFAULT_REPORT_PDF_OPTIONS.showPageNumbers,
          footnote: typeof saved.footnote === 'string' ? saved.footnote : '',
          landscape: false,
        };
      }
    } catch {
      // Storage unavailable or corrupt: fall back to defaults.
    }
    return { ...DEFAULT_REPORT_PDF_OPTIONS };
  }

  function saveOptions(options: ReportPdfOptions): void {
    try {
      const { showAddress, showGeneratedAt, showGeneratedBy, showPageNumbers, footnote } = options;
      localStorage.setItem(
        storageKey(),
        JSON.stringify({
          showAddress,
          showGeneratedAt,
          showGeneratedBy,
          showPageNumbers,
          footnote,
        }),
      );
    } catch {
      // Remembering the choice is a convenience only.
    }
  }

  async function openPdf() {
    if (!pdf || !canExportReportPdf()) return;
    const compareInitial = pdfCompareAvailable && pdfCompareInitial;
    let spec: ReportPdfSpec;
    try {
      spec = await pdf({ compare: compareInitial, thousands: reportDisplay.thousands });
    } catch (e) {
      toast.error(`Gagal menyiapkan PDF: ${(e as Error).message}`);
      return;
    }
    pdfSession = {
      build: pdf,
      thousandsInitial: reportDisplay.thousands,
      compareAvailable: pdfCompareAvailable,
      compareInitial,
      ctx: {
        workspaceName: tenant.name ?? 'Workspace',
        workspaceAddress: tenant.available.find((t) => t.id === tenant.id)?.address ?? null,
        generatedBy: auth.user?.name ?? null,
        generatedAt: new Date(),
      },
      initial: { ...loadOptions(), landscape: spec.preferLandscape ?? false },
    };
  }

  function pdfDownloaded(options: ReportPdfOptions, filename: string) {
    saveOptions(options);
    pdfSession = null;
    toast.success(`PDF diunduh: ${filename}`);
  }
</script>

<button
  type="button"
  class="inline-flex h-9 items-center gap-2 rounded-md border border-border-default bg-card-bg px-3 text-sm font-semibold hover:bg-page-bg disabled:cursor-not-allowed disabled:opacity-50"
  disabled={disabled || !downloadReady}
  onclick={() => (pickerOpen = true)}
  data-testid="report-download"
>
  <Download class="h-4 w-4" aria-hidden="true" />
  Download
</button>

<DownloadFormatModal
  open={pickerOpen}
  title={`Download ${title}`}
  {description}
  {unavailable}
  onClose={() => (pickerOpen = false)}
  onDownload={pickFormat}
/>

{#if pdfSession}
  <ReportPdfDialog
    reportTitle={title}
    buildSpec={pdfSession.build}
    thousandsInitial={pdfSession.thousandsInitial}
    compareAvailable={pdfSession.compareAvailable}
    compareInitial={pdfSession.compareInitial}
    ctx={pdfSession.ctx}
    initial={pdfSession.initial}
    onDownloaded={pdfDownloaded}
    onClose={() => (pdfSession = null)}
  />
{/if}
