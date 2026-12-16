<script lang="ts">
  import { Switch } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    disabled?: boolean;
    ariaLabel?: string;
    title?: string;
    testId?: string;
    class?: string;
    children?: Snippet;
  }

  let {
    checked,
    onCheckedChange,
    disabled = false,
    ariaLabel,
    title,
    testId,
    class: className,
    children,
  }: Props = $props();
</script>

<Switch.Root
  bind:checked={() => checked, onCheckedChange}
  {disabled}
  aria-label={ariaLabel}
  {title}
  data-testid={testId}
  class={className}
>
  {@render children?.()}
</Switch.Root>
