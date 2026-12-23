<script lang="ts">
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
  import { reportDisplay } from '$lib/stores/report-display.svelte.js';
  import ReportDownload from './ReportDownload.svelte';
  import type { PdfBuildOptions, ReportPdfSpec } from './pdf-spec.js';

  interface Props {
    title: string;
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
</script>

<div class="px-6 py-6">
  <header class="mb-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between">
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
      {#if pdf !== undefined || excel !== undefined}
        <ReportDownload {title} {pdf} {pdfCompareAvailable} {pdfCompareInitial} {excel} />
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
