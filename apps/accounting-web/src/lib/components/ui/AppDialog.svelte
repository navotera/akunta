<script lang="ts">
  import { beforeNavigate } from '$app/navigation';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { dialogs } from '$lib/stores/dialogs.svelte.js';

  const request = $derived(dialogs.current);
  let value = $state('');

  $effect.pre(() => {
    value = request?.value ?? '';
  });

  // An unanswered question must not act on the page the user has left.
  beforeNavigate(() => dialogs.settle(null));

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    dialogs.settle(request?.kind === 'prompt' ? value : '');
  }
</script>

<!-- Mounted per request so its portal lands above a dialog that is already open. -->
{#if request}
  <Dialog
    open
    size="sm"
    title={request.title}
    description={request.message}
    closeOnOutsideClick={false}
    testId="app-dialog"
    class="break-words"
    onClose={() => dialogs.settle(null)}
  >
    <form id="app-dialog-form" onsubmit={submit}>
      {#if request.kind === 'prompt'}
        <label class="block text-sm font-medium text-text-default" for="app-dialog-input"
          >{request.label}</label
        >
        <input
          id="app-dialog-input"
          class="mt-1 w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
          autocomplete="off"
          required
          bind:value
          data-testid="app-dialog-input"
        />
      {/if}
    </form>
    {#snippet footer()}
      {#if request.kind !== 'alert'}
        <button
          type="button"
          class="rounded-md border border-border-default px-4 py-2 text-sm font-semibold"
          onclick={() => dialogs.settle(null)}
          data-testid="app-dialog-cancel"
        >
          Batal
        </button>
      {/if}
      <button
        type="submit"
        form="app-dialog-form"
        class="rounded-md px-4 py-2 text-sm font-semibold text-white {request.danger
          ? 'bg-danger hover:opacity-90'
          : 'bg-primary hover:bg-primary-active'}"
        data-testid="app-dialog-confirm"
      >
        {request.confirmLabel ?? 'Lanjutkan'}
      </button>
    {/snippet}
  </Dialog>
{/if}
