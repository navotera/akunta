<script lang="ts">
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import IntegrationSetupWizard from '$lib/components/shell/IntegrationSetupWizard.svelte';
  import { ecopaIntegrationApi } from '$lib/api/ecopa-integration.js';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { RESUME_HREF } from '$lib/stores/workspace.svelte.js';

  let setupRequired = $state<boolean | null>(null);
  let integrationError = $state<string | null>(null);

  onMount(async () => {
    try {
      const integration = await ecopaIntegrationApi.publicStatus();
      setupRequired = !integration.configured;
      if (!setupRequired) await continueToApplication(integration.integration_status === 'off');
    } catch (caught) {
      integrationError =
        caught instanceof Error ? caught.message : 'Status integrasi tidak dapat diperiksa.';
    }
  });

  async function continueToApplication(local = false) {
    const user = await auth.refresh();
    await goto(user ? RESUME_HREF : local ? '/login?local=1' : '/login', {
      replaceState: true,
    });
  }
</script>

{#if setupRequired === null && !integrationError}
  <Dialog
    open
    title="Memeriksa integrasi"
    size="sm"
    dismissible={false}
    hideTitle
    testId="integration-loading"
    onClose={() => {}}
  >
    <div class="py-2 text-center">
      <div
        class="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-border-default border-t-primary"
        aria-hidden="true"
      ></div>
      <p class="font-semibold text-text-strong" aria-hidden="true">Memeriksa integrasi</p>
      <p class="mt-2 text-sm text-text-muted">Mohon tunggu sebentar…</p>
    </div>
  </Dialog>
{:else if integrationError}
  <div class="flex min-h-screen items-center justify-center px-4">
    <div
      class="w-full max-w-sm rounded-xl border border-border-default bg-card-bg p-6 text-center shadow-md"
    >
      <h1 class="font-semibold text-text-strong">Integrasi belum dapat diperiksa</h1>
      <p class="mt-2 text-sm text-text-muted">{integrationError}</p>
      <button
        type="button"
        class="mt-5 w-full rounded-md bg-primary px-4 py-2 font-semibold text-white hover:bg-primary-active"
        onclick={() => window.location.reload()}
      >
        Coba lagi
      </button>
    </div>
  </div>
{:else if setupRequired}
  <IntegrationSetupWizard onActivated={() => continueToApplication()} />
{/if}
