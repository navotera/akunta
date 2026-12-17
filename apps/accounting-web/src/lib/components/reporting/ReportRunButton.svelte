<script lang="ts">
  import { RotateCw } from '@lucide/svelte';

  interface Props {
    onclick: () => void | Promise<void>;
    loading?: boolean;
    /** Extra reason to disable the button (e.g. nothing selected yet). */
    disabled?: boolean;
    testId?: string;
  }

  let { onclick, loading = false, disabled = false, testId = 'report-run' }: Props = $props();
</script>

<!-- Icon-only to keep the filter row compact; label lives in the tooltip and accessible name. -->
<button
  type="button"
  class="inline-flex h-9 w-9 items-center justify-center rounded-md bg-primary text-white hover:bg-primary-active disabled:opacity-50"
  {onclick}
  disabled={loading || disabled}
  aria-label={loading ? 'Memuat laporan' : 'Tampilkan laporan'}
  title={loading ? 'Memuat…' : 'Tampilkan'}
  data-testid={testId}
>
  <RotateCw class="h-4 w-4 {loading ? 'animate-spin' : ''}" aria-hidden="true" />
</button>
