<script lang="ts">
  import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';

  export type BookMode = 'internal' | 'fiscal';
  export type BookToggleValue = BookMode | 'both';

  interface Props {
    value: BookToggleValue;
    disabled?: boolean;
    includeBoth?: boolean;
    onChange: (value: BookToggleValue) => void | Promise<void>;
  }

  let { value, disabled = false, includeBoth = false, onChange }: Props = $props();

  const activeClass: Record<BookToggleValue, string> = {
    internal: 'bg-[#22c55e] text-white',
    fiscal: 'bg-[#facc15] text-[#5a4300]',
    both: 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white',
  };

  const options = $derived([
    { value: 'internal' as const, label: 'Intern' },
    { value: 'fiscal' as const, label: 'Fiskal' },
    ...(includeBoth ? [{ value: 'both' as const, label: 'Intern & Fiskal' }] : []),
  ]);
</script>

<SegmentedControl
  {value}
  {options}
  {disabled}
  onValueChange={(next) => void onChange(next)}
  ariaLabel="Pilih buku laporan"
  class="flex items-center gap-1 rounded-full border border-border-default bg-card-bg p-1 text-sm shadow-xs"
  itemClass={(option, active) =>
    `rounded-full px-3 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
      active ? activeClass[option] : 'text-text-muted hover:text-text-default'
    }`}
/>
