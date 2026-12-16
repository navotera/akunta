<script lang="ts">
  import { attachmentApi, type Attachment } from '$lib/api/attachment.js';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';

  interface Props {
    attachment: Attachment;
    attachments?: Attachment[];
    onClose: () => void;
  }

  let { attachment, attachments, onClose }: Props = $props();
  let selectedId = $state<string | null>(null);
  const galleryItems = $derived(attachments?.length ? attachments : [attachment]);
  const selectedAttachment = $derived(
    galleryItems.find((item) => item.id === (selectedId ?? attachment.id)) ?? attachment,
  );
  let previewUrl = $state<string | null>(null);
  let loading = $state(true);
  let error = $state<string | null>(null);

  $effect(() => {
    const id = selectedAttachment.id;
    let active = true;
    previewUrl = null;
    error = null;
    loading = true;
    void attachmentApi
      .show(id)
      .then(
        (detail) => {
          if (!active) return;
          previewUrl = detail.url ?? null;
          if (!previewUrl) error = 'Lampiran tidak dapat dimuat.';
        },
        (caught) => {
          if (active) error = caught instanceof Error ? caught.message : 'Lampiran gagal dibuka.';
        },
      )
      .finally(() => {
        if (active) loading = false;
      });
    return () => {
      active = false;
    };
  });
</script>

<Dialog
  open
  title={selectedAttachment.filename}
  description={`${Math.max(1, Math.round(selectedAttachment.size_bytes / 1024))} KB`}
  size="2xl"
  testId="saved-attachment-preview-modal"
  class="max-h-[92vh]"
  {onClose}
>
  {#snippet actions()}
    {#if previewUrl}
      <a
        href={previewUrl}
        download={selectedAttachment.filename}
        class="rounded-md border border-border-default px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary"
        >Unduh</a
      >
    {/if}
    <button
      type="button"
      class="rounded-md border border-border-default px-3 py-1.5 text-xs font-semibold hover:border-danger hover:text-danger"
      onclick={onClose}
      data-testid="saved-attachment-preview-close">Tutup</button
    >
  {/snippet}

  <div class="flex min-h-48 items-center justify-center overflow-auto rounded-md bg-page-bg p-4">
    {#if loading}
      <p class="text-sm text-text-muted">Memuat lampiran…</p>
    {:else if error || !previewUrl}
      <p class="text-sm text-danger" role="alert">{error ?? 'Lampiran tidak dapat dimuat.'}</p>
    {:else if selectedAttachment.mime_type?.startsWith('image/')}
      <img
        src={previewUrl}
        alt={selectedAttachment.filename}
        class="max-h-[70vh] max-w-full rounded-md object-contain"
        onerror={() => (error = 'Gambar lampiran tidak dapat dimuat.')}
        data-testid="saved-attachment-preview-image"
      />
    {:else if selectedAttachment.mime_type === 'application/pdf'}
      <iframe
        src={previewUrl}
        title={`Preview ${selectedAttachment.filename}`}
        class="h-[70vh] w-full rounded-md border border-border-default bg-white"
        data-testid="saved-attachment-preview-pdf"
      ></iframe>
    {:else}
      <p class="text-sm text-text-muted">Preview tidak tersedia untuk tipe file ini.</p>
    {/if}
  </div>
  {#if galleryItems.length > 1}
    <nav
      class="mt-3 flex gap-2 overflow-x-auto border-t border-border-default pt-3"
      aria-label="Galeri lampiran jurnal"
      data-testid="attachment-gallery"
    >
      <SegmentedControl
        value={selectedAttachment.id}
        options={galleryItems.map((item) => ({
          value: item.id,
          ariaLabel: `Lihat ${item.filename}`,
          testId: `attachment-gallery-item-${item.id}`,
        }))}
        onValueChange={(id) => (selectedId = id)}
        class="flex gap-2"
        itemClass={(_, active) =>
          `flex min-w-28 max-w-40 shrink-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${
            active
              ? 'border-primary bg-primary-light'
              : 'border-border-default hover:border-primary'
          }`}
      >
        {#snippet item(option)}
          {@const file = galleryItems.find((entry) => entry.id === option.value) ?? attachment}
          {#if file.mime_type?.startsWith('image/') && file.thumbnail_url}
            <img src={file.thumbnail_url} alt="" class="h-9 w-9 shrink-0 rounded object-cover" />
          {:else}
            <span
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-page-bg font-bold text-text-muted"
            >
              {file.mime_type === 'application/pdf' ? 'PDF' : 'FILE'}
            </span>
          {/if}
          <span class="truncate">{file.filename}</span>
        {/snippet}
      </SegmentedControl>
    </nav>
  {/if}
</Dialog>
