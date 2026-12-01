<script lang="ts">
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
  <svg
    class="h-4 w-4 {loading ? 'animate-spin' : ''}"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </svg>
</button>
