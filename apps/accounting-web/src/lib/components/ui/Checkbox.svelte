<script lang="ts">
  import { Checkbox } from 'bits-ui';
  interface Props {
    checked?: boolean;
    indeterminate?: boolean;
    disabled?: boolean;
    name?: string;
    value?: string;
    ariaLabel?: string;
    testId?: string;
    title?: string;
    'aria-describedby'?: string;
    class?: string;
    onclick?: (event: MouseEvent) => void;
    onCheckedChange?: (checked: boolean) => void;
  }

  let {
    checked = $bindable(),
    indeterminate = false,
    disabled = false,
    name,
    value,
    ariaLabel,
    testId,
    class: className = '',
    onCheckedChange,
    title,
    'aria-describedby': describedBy,
    onclick,
  }: Props = $props();
</script>

<Checkbox.Root
  bind:checked={
    () => checked ?? false,
    (next) => {
      checked = next;
      onCheckedChange?.(next);
    }
  }
  {indeterminate}
  {disabled}
  {name}
  {value}
  aria-label={ariaLabel}
  aria-describedby={describedBy}
  {title}
  {onclick}
  data-testid={testId}
  class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-gray-400 bg-card-bg text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary {className}"
>
  {#snippet children({ checked: on, indeterminate: mixed })}
    {#if mixed}
      <svg viewBox="0 0 12 12" class="h-3 w-3" aria-hidden="true"
        ><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg
      >
    {:else if on}
      <svg viewBox="0 0 12 12" class="h-3 w-3" fill="none" aria-hidden="true"
        ><path
          d="m2.5 6.2 2.3 2.3 4.7-5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      >
    {/if}
  {/snippet}
</Checkbox.Root>
