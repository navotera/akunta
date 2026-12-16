<script module lang="ts">
  export type DownloadFormat = 'pdf' | 'xlsx';
</script>

<script lang="ts">
  let {
    open,
    title = 'Download',
    description = '',
    onClose,
    onDownload,
  }: {
    open: boolean;
    title?: string;
    description?: string;
    onClose: () => void;
    onDownload: (format: DownloadFormat) => Promise<void>;
  } = $props();

  let busy = $state<DownloadFormat | null>(null);
  let error = $state<string | null>(null);

  const options: { format: DownloadFormat; label: string; detail: string; tone: string }[] = [
    { format: 'pdf', label: 'PDF', detail: 'Siap cetak dan dibagikan', tone: 'text-danger' },
    { format: 'xlsx', label: 'Excel', detail: 'Bisa diolah lagi (.xlsx)', tone: 'text-success' },
  ];

  async function pick(format: DownloadFormat) {
    busy = format;
    error = null;
    try {
      await onDownload(format);
      onClose();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = null;
    }
  }

  function close() {
    if (busy) return;
    error = null;
    onClose();
  }
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && close()} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    role="presentation"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    onclick={close}
  >
    <div
      class="w-full max-w-sm rounded-lg bg-card-bg p-6 shadow-lg"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-format-title"
      tabindex="-1"
      data-testid="download-format-modal"
    >
      <h2 id="download-format-title" class="text-lg font-bold">{title}</h2>
      <p class="mt-1 text-sm text-text-muted">{description || 'Pilih format file.'}</p>

      <div class="mt-4 grid grid-cols-2 gap-3">
        {#each options as option (option.format)}
          <button
            type="button"
            class="flex flex-col items-center gap-1 rounded-lg border border-border-default p-4 text-center hover:border-primary hover:bg-page-bg disabled:cursor-wait disabled:opacity-60"
            disabled={busy !== null}
            onclick={() => void pick(option.format)}
            data-testid={`download-format-${option.format}`}
          >
            <svg
              class={`h-8 w-8 ${option.tone}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              ><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path
                d="M14 3v5h5"
              /></svg
            >
            <span class="text-sm font-semibold"
              >{busy === option.format ? 'Menyiapkan…' : option.label}</span
            >
            <span class="text-xs text-text-muted">{option.detail}</span>
          </button>
        {/each}
      </div>

      {#if error}
        <p role="alert" class="mt-3 text-sm text-danger">{error}</p>
      {/if}

      <div class="mt-5 flex justify-end">
        <button
          type="button"
          class="rounded-md border border-border-default px-4 py-2 text-sm font-semibold hover:bg-page-bg disabled:opacity-50"
          disabled={busy !== null}
          onclick={close}
        >
          Batal
        </button>
      </div>
    </div>
  </div>
{/if}
