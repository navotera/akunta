<script lang="ts">
  import { onDestroy } from 'svelte';
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import {
    buildReportPdf,
    buildReportPreview,
    reportPdfFilename,
    type ReportPdfContext,
    type ReportPdfOptions,
  } from '$lib/utils/report-pdf.js';
  import type { PdfBuildOptions, ReportPdfSpec } from './pdf-spec.js';
  import { RadioGroup } from 'bits-ui';

  interface Props {
    reportTitle: string;
    /** Builds the report for the chosen options; `compare` adds the previous period. */
    buildSpec: (opts: PdfBuildOptions) => ReportPdfSpec | Promise<ReportPdfSpec>;
    /** Amounts in thousands, as on screen when the dialog opens. */
    thousandsInitial?: boolean;
    /** Show the "Bandingkan periode sebelumnya" checkbox (permission and book mode allow it). */
    compareAvailable?: boolean;
    compareInitial?: boolean;
    /** `generatedAt` is fixed when the dialog opens so preview and download match. */
    ctx: ReportPdfContext;
    initial: ReportPdfOptions;
    onDownloaded: (options: ReportPdfOptions, filename: string) => void;
    onClose: () => void;
  }

  let {
    reportTitle,
    buildSpec,
    compareAvailable = false,
    compareInitial = false,
    thousandsInitial = false,
    ctx,
    initial,
    onDownloaded,
    onClose,
  }: Props = $props();

  // The dialog is mounted fresh each time it opens, so seeding from `initial` once is intended.
  // svelte-ignore state_referenced_locally
  let showAddress = $state(initial.showAddress);
  // svelte-ignore state_referenced_locally
  let showGeneratedAt = $state(initial.showGeneratedAt);
  // svelte-ignore state_referenced_locally
  let showGeneratedBy = $state(initial.showGeneratedBy);
  // svelte-ignore state_referenced_locally
  let showPageNumbers = $state(initial.showPageNumbers);
  // svelte-ignore state_referenced_locally
  let footnote = $state(initial.footnote);
  // svelte-ignore state_referenced_locally
  let landscape = $state(initial.landscape);
  // The previous period is only included when this box is ticked.
  // svelte-ignore state_referenced_locally
  let compare = $state(compareAvailable && compareInitial);
  // Amounts without the last three digits ("dalam ribuan").
  // svelte-ignore state_referenced_locally
  let thousands = $state(thousandsInitial);
  // Until the user picks an orientation, it follows what suits the report (wider with comparison).
  let landscapeTouched = $state(false);

  const hasAddress = $derived(Boolean(ctx.workspaceAddress?.trim()));
  const FOOTNOTE_MAX = 300;
  /** Only free-text typing is debounced; checkboxes and orientation update immediately. */
  const TYPING_DEBOUNCE_MS = 200;

  // The iframe is loaded once (srcdoc never changes afterwards). Later previews only replace
  // the page markup inside it, so the user's scroll position survives every option change.
  let frameSrcdoc = $state<string | null>(null);
  let frame = $state<HTMLIFrameElement | undefined>();
  let frameLoaded = false;
  let latestBody = '';
  let pageCount = $state(0);
  let generating = $state(true);
  let downloading = $state(false);
  let error = $state<string | null>(null);

  // svelte-ignore state_referenced_locally
  let lastFootnote = initial.footnote.trim();
  let generation = 0;
  let disposed = false;

  function swapPreviewBody() {
    const win = frame?.contentWindow;
    const body = frame?.contentDocument?.body;
    if (!win || !body) return;
    const { scrollX, scrollY } = win;
    body.innerHTML = latestBody;
    win.scrollTo(scrollX, scrollY);
  }

  function showPreview(preview: { html: string; body: string }) {
    latestBody = preview.body;
    if (frameSrcdoc === null) frameSrcdoc = preview.html;
    else if (frameLoaded) swapPreviewBody();
  }

  function onFrameLoad() {
    frameLoaded = true;
    swapPreviewBody(); // a newer preview may have arrived while the frame was loading
  }

  function currentOptions(): ReportPdfOptions {
    return {
      showAddress,
      showGeneratedAt,
      showGeneratedBy,
      showPageNumbers,
      footnote: footnote.trim(),
      landscape,
    };
  }

  // Live HTML preview, laid out by the same pass as the PDF. The previous preview stays on
  // screen until the new one is ready, so toggling an option never flashes empty.
  $effect(() => {
    let options = currentOptions();
    const withCompare = compareAvailable && compare;
    const inThousands = thousands;
    const touched = landscapeTouched;
    const mine = ++generation;
    const typing = options.footnote !== lastFootnote;
    lastFootnote = options.footnote;

    const run = async () => {
      try {
        const spec = await buildSpec({ compare: withCompare, thousands: inThousands });
        if (disposed || mine !== generation) return;
        if (!touched) options = { ...options, landscape: spec.preferLandscape ?? false };
        const preview = await buildReportPreview(spec, options, ctx);
        if (disposed || mine !== generation) return;
        if (!touched) landscape = options.landscape;
        showPreview(preview);
        pageCount = preview.pages;
        error = null;
      } catch (e) {
        if (!disposed && mine === generation)
          error = `Gagal membuat pratinjau: ${(e as Error).message}`;
      } finally {
        if (!disposed && mine === generation) generating = false;
      }
    };

    if (!typing) {
      void run();
      return;
    }
    const timer = setTimeout(run, TYPING_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  onDestroy(() => {
    disposed = true;
  });

  async function download() {
    if (downloading) return;
    downloading = true;
    error = null;
    try {
      // Always built from the options on screen, even if a preview refresh is still pending.
      const options = currentOptions();
      const spec = await buildSpec({ compare: compareAvailable && compare, thousands });
      const doc = await buildReportPdf(spec, options, ctx);
      const filename = reportPdfFilename(spec, ctx);
      doc.save(filename);
      onDownloaded(options, filename);
    } catch (e) {
      error = `Gagal membuat PDF: ${(e as Error).message}`;
    } finally {
      downloading = false;
    }
  }
</script>

<Dialog
  open
  title="Pratinjau & Unduh PDF"
  size="2xl"
  dismissible={!downloading}
  testId="report-pdf-dialog"
  class="h-[92vh]"
  {onClose}
>
  {#snippet actions()}
    <button
      type="button"
      class="rounded-md border border-border-default px-4 py-2 text-sm font-semibold hover:bg-page-bg disabled:opacity-50"
      onclick={onClose}
      disabled={downloading}
      data-testid="report-pdf-cancel">Tutup</button
    >
    <button
      type="button"
      class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
      onclick={download}
      disabled={downloading}
      data-testid="report-pdf-confirm">{downloading ? 'Mengunduh…' : 'Unduh PDF'}</button
    >
  {/snippet}
  <p class="-mt-2 mb-3 truncate text-sm text-text-muted">
    {reportTitle} &middot; Header: {ctx.workspaceName}{#if pageCount}
      &middot; {pageCount} halaman{/if}
  </p>
  <div
    class="-mx-6 -mb-4 grid h-[calc(100%-2rem)] min-h-0 grid-cols-1 border-t border-border-default lg:grid-cols-[20rem_1fr]"
  >
    <form
      class="space-y-4 overflow-y-auto border-b border-border-default p-5 text-sm lg:border-b-0 lg:border-r"
      onsubmit={(e) => {
        e.preventDefault();
        void download();
      }}
    >
      <fieldset class="space-y-2">
        <legend class="mb-1 font-medium">Tampilkan</legend>
        <label class="flex items-center gap-2">
          <Checkbox bind:checked={thousands} testId="pdf-opt-thousands" />
          Dalam ribuan (hilangkan tiga angka terakhir)
        </label>
        {#if compareAvailable}
          <label class="flex items-center gap-2">
            <Checkbox bind:checked={compare} testId="pdf-opt-compare" />
            Bandingkan periode sebelumnya
          </label>
        {/if}
        <label class="flex items-center gap-2">
          <Checkbox bind:checked={showAddress} disabled={!hasAddress} testId="pdf-opt-address" />
          <span>
            Alamat workspace
            {#if !hasAddress}
              <span class="block text-xs text-text-muted">Belum diisi di Entity Profile.</span>
            {/if}
          </span>
        </label>
        <label class="flex items-center gap-2">
          <Checkbox bind:checked={showGeneratedAt} testId="pdf-opt-generated-at" />
          Tanggal dan jam dibuat
        </label>
        <label class="flex items-center gap-2">
          <Checkbox bind:checked={showGeneratedBy} testId="pdf-opt-generated-by" />
          Nama pembuat laporan
        </label>
        <label class="flex items-center gap-2">
          <Checkbox bind:checked={showPageNumbers} testId="pdf-opt-page-numbers" />
          Nomor halaman
        </label>
      </fieldset>

      <label class="block">
        <span class="mb-1 block font-medium">Catatan kaki (opsional)</span>
        <textarea
          class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
          rows="4"
          maxlength={FOOTNOTE_MAX}
          placeholder="Teks yang dicetak di bagian bawah setiap halaman"
          bind:value={footnote}
          data-testid="pdf-opt-footnote"
        ></textarea>
        <span class="mt-0.5 block text-right text-xs text-text-muted"
          >{footnote.length}/{FOOTNOTE_MAX}</span
        >
      </label>

      <fieldset>
        <legend class="mb-1 font-medium">Orientasi kertas (A4)</legend>
        <RadioGroup.Root
          bind:value={
            () => (landscape ? 'landscape' : 'portrait'),
            (next) => {
              landscape = next === 'landscape';
              landscapeTouched = true;
            }
          }
          orientation="horizontal"
          aria-label="Orientasi kertas"
          class="flex gap-4"
        >
          {#each [{ value: 'portrait', label: 'Potret' }, { value: 'landscape', label: 'Lanskap' }] as option (option.value)}
            <label class="flex cursor-pointer items-center gap-2">
              <RadioGroup.Item
                value={option.value}
                data-testid={`pdf-opt-${option.value}`}
                class="grid h-4 w-4 place-items-center rounded-full border border-border-default bg-card-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-[state=checked]:border-[5px] data-[state=checked]:border-primary"
              />
              {option.label}
            </label>
          {/each}
        </RadioGroup.Root>
      </fieldset>

      {#if error}
        <p class="text-danger" role="alert" data-testid="report-pdf-error">{error}</p>
      {/if}
    </form>
    <div class="relative min-h-[18rem] bg-page-bg">
      {#if frameSrcdoc !== null}
        <iframe
          bind:this={frame}
          title="Pratinjau {reportTitle}"
          srcdoc={frameSrcdoc}
          sandbox="allow-same-origin"
          onload={onFrameLoad}
          class="h-full w-full border-0"
          data-testid="report-pdf-preview"
        ></iframe>
      {/if}
      {#if generating && frameSrcdoc === null}
        <div
          class="absolute inset-0 flex items-center justify-center text-sm text-text-muted"
          role="status"
          data-testid="report-pdf-generating"
        >
          Membuat pratinjau…
        </div>
      {/if}
    </div>
  </div>
</Dialog>
