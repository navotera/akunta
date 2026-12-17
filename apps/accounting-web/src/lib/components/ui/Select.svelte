<script lang="ts" module>
  export interface SelectOption<T> {
    value: T;
    label: string;
    disabled?: boolean;
    /** Native tooltip on the option, e.g. extra detail that does not fit the label. */
    title?: string;
  }
</script>

<script lang="ts" generics="T">
  import { Select } from 'bits-ui';
  import ChevronIcon from '$lib/components/ui/ChevronIcon.svelte';

  interface Props {
    value: T;
    options: SelectOption<T>[];
    placeholder?: string;
    disabled?: boolean;
    size?: 'sm' | 'md';
    variant?: 'outline' | 'ghost';
    tone?: 'default' | 'success' | 'danger';
    ariaLabel?: string;
    testId?: string;
    id?: string;
    class?: string;
    onValueChange?: (value: T) => void;
  }

  let {
    value = $bindable(),
    options,
    placeholder = 'Pilih…',
    disabled = false,
    size = 'md',
    variant = 'outline',
    tone = 'default',
    ariaLabel,
    testId,
    id,
    class: className = 'w-full',
    onValueChange,
  }: Props = $props();

  const selectedIndex = $derived.by(() => {
    const exact = options.findIndex((option) => option.value === value);
    if (exact >= 0) return exact;
    return options.findIndex((option) => String(option.value ?? '') === String(value ?? ''));
  });
  const selectedLabel = $derived(selectedIndex >= 0 ? options[selectedIndex].label : '');

  function handleChange(key: string) {
    const option = options[Number(key)];
    if (!option || option.value === value) return;
    value = option.value;
    onValueChange?.(option.value);
  }

  const sizeClass = $derived(size === 'sm' ? 'h-9 pl-2 pr-7 text-sm' : 'h-9 pl-3 pr-8 text-sm');
  const variantClass = $derived(
    variant === 'ghost'
      ? 'border-transparent bg-transparent font-semibold hover:bg-page-bg'
      : tone === 'success'
        ? 'border-paid/40 bg-card-bg'
        : tone === 'danger'
          ? 'border-danger/40 bg-card-bg'
          : 'border-border-default bg-card-bg',
  );
  const toneClass = $derived(
    tone === 'success'
      ? 'font-semibold text-[#0d9448]'
      : tone === 'danger'
        ? 'font-semibold text-danger'
        : 'text-text-default',
  );
</script>

<Select.Root
  type="single"
  value={selectedIndex >= 0 ? String(selectedIndex) : ''}
  onValueChange={handleChange}
  {disabled}
>
  <Select.Trigger
    {id}
    aria-label={ariaLabel}
    data-testid={testId}
    class="relative inline-flex min-w-0 items-center rounded-md border text-left focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-page-bg disabled:text-text-muted {sizeClass} {variantClass} {toneClass} {className}"
  >
    <span class="block truncate" class:text-text-muted={selectedIndex < 0}>
      {selectedIndex >= 0 ? selectedLabel : placeholder}
    </span>
    <span class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-text-muted">
      <ChevronIcon class="h-4 w-4" />
    </span>
  </Select.Trigger>
  <Select.Portal>
    <Select.Content
      sideOffset={4}
      class="z-[70] max-h-[min(18rem,var(--bits-select-content-available-height))] w-[var(--bits-select-anchor-width)] min-w-[8rem] overflow-hidden rounded-md border border-border-default bg-card-bg py-1 shadow-lg"
    >
      <Select.Viewport class="max-h-[inherit] overflow-y-auto">
        {#each options as option, index (index)}
          <Select.Item
            value={String(index)}
            label={option.label}
            disabled={option.disabled}
            title={option.title}
            class="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-sm text-text-default outline-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-page-bg data-[selected]:font-semibold data-[selected]:text-primary data-[disabled]:opacity-50"
          >
            <span class="truncate">{option.label}</span>
          </Select.Item>
        {/each}
      </Select.Viewport>
    </Select.Content>
  </Select.Portal>
</Select.Root>
