<script lang="ts">
  import { Download } from '@lucide/svelte';
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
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
    breadcrumb: string;
    subtitle?: string | null;
    actions?: import('svelte').Snippet;
    toolbar?: import('svelte').Snippet;
    /** Table search; sits in the right-hand group with the display unit and export buttons. */
    search?: import('svelte').Snippet;
    children?: import('svelte').Snippet;
    /**
     * Builds the PDF content from the report currently on screen. With `compare` it also adds the
     * previous period (fetching it when the page has not). Omit it for pages without a PDF
     * export; pass null while there is nothing to export yet (the button is then disabled).
     */
    pdf?: ((opts: PdfBuildOptions) => ReportPdfSpec | Promise<ReportPdfSpec>) | null;
    /** Whether the PDF dialog offers "Bandingkan periode sebelumnya" (permission and book mode). */
    pdfCompareAvailable?: boolean;
    /** Initial state of that checkbox: the page is currently comparing. */
    pdfCompareInitial?: boolean;
    /**
     * Downloads the report on screen as Excel from the server. Omit it when the report has no
     * Excel export; pass null while there is nothing to download yet.
     */
    excel?: (() => Promise<void>) | null;
  }

  let {
    title,
    breadcrumb,
    subtitle = null,
    actions,
    toolbar,
    search,
    children,
    pdf,
    pdfCompareAvailable = false,
    pdfCompareInitial = false,
    excel,
  }: Props = $props();

  // One Download button: it opens the PDF/Excel picker; PDF then opens the PDF dialog.
  const hasDownload = $derived(pdf !== undefined || excel !== undefined);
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

<div class="px-6 py-6">
  <header class="mb-4">
    <p class="text-xs font-medium text-text-muted">{breadcrumb}</p>
    <div class="mt-1 flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between">
      <div>
        <h1 class="text-2xl font-bold leading-tight text-text-default">{title}</h1>
        {#if subtitle}
          <p class="mt-1 text-sm text-text-muted">
            {subtitle}{#if reportDisplay.thousands}
              &middot; dalam ribuan Rupiah{/if}
          </p>
        {/if}
      </div>
      {#if actions}
        <div class="flex flex-wrap items-end gap-3">{@render actions()}</div>
      {/if}
    </div>
  </header>

  <!-- Filter row: period/date filter, compare toggle, run, display unit and export all live here.
       The book switch in the header stays on its own. -->
  <section
    class="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-border-default bg-card-bg p-3"
  >
    {#if toolbar}{@render toolbar()}{/if}
    <!-- One right-aligned group: when the row is too narrow it wraps as a whole. -->
    <div class="ml-auto flex items-center gap-3">
      {#if search}{@render search()}{/if}
      <label class="flex h-9 items-center gap-2 text-sm" title="Hilangkan tiga angka terakhir">
        <Checkbox bind:checked={reportDisplay.thousands} testId="report-thousands" />
        Dalam ribuan
      </label>
      {#if hasDownload}
        <button
          type="button"
          class="inline-flex h-9 items-center gap-2 rounded-md border border-border-default bg-card-bg px-3 text-sm font-semibold hover:bg-page-bg disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!downloadReady}
          onclick={() => (pickerOpen = true)}
          data-testid="report-download"
        >
          <Download class="h-4 w-4" aria-hidden="true" />
          Download
        </button>
      {/if}
    </div>
  </section>

  <!-- Figures never wrap: the account-name column gives way first, and a very narrow screen
       scrolls sideways instead of breaking amounts over two lines. -->
  <section
    class="overflow-x-auto rounded-lg border border-border-default bg-card-bg shadow-xs [&_.tabnum]:whitespace-nowrap [&_td.font-mono]:whitespace-nowrap"
  >
    {@render children?.()}
  </section>
</div>

<DownloadFormatModal
  open={pickerOpen}
  title={`Download ${title}`}
  description="Pilih format file untuk laporan yang sedang tampil."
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
