<script lang="ts" module>
  export interface SegmentedOption<T extends string> {
    value: T;
    label?: string;
    disabled?: boolean;
    testId?: string;
    id?: string;
    ariaLabel?: string;
  }
</script>

<script lang="ts" generics="T extends string">
  import { ToggleGroup } from 'bits-ui';
  import type { Snippet } from 'svelte';
  interface Props {
    value: T | '';
    options: SegmentedOption<T>[];
    onValueChange: (value: T) => void;
    itemClass: (value: T, active: boolean) => string;
    disabled?: boolean;
    ariaLabel?: string;
    'aria-describedby'?: string;
    orientation?: 'horizontal' | 'vertical';
    testId?: string;
    class?: string;
    item?: Snippet<[SegmentedOption<T>, boolean]>;
  }

  let {
    value,
    options,
    onValueChange,
    itemClass,
    disabled = false,
    ariaLabel,
    orientation = 'horizontal',
    testId,
    class: className,
    item,
    'aria-describedby': describedBy,
  }: Props = $props();

  // A click on the pressed item emits '' in bits-ui; report the current value instead so the
  // group never empties and callers still see the re-click like the old buttons did.
  function pick(next: string) {
    const picked = (next || value) as T | '';
    if (picked) onValueChange(picked);
  }
</script>

<ToggleGroup.Root
  type="single"
  bind:value={() => value, pick}
  {disabled}
  {orientation}
  rovingFocus={false}
  aria-label={ariaLabel}
  aria-describedby={describedBy}
  data-testid={testId}
  class={className}
>
  {#each options as option (option.value)}
    <ToggleGroup.Item
      value={option.value}
      disabled={option.disabled}
      id={option.id}
      aria-label={option.ariaLabel}
      data-testid={option.testId}
      class={itemClass(option.value, option.value === value)}
    >
      {#if item}{@render item(option, option.value === value)}{:else}{option.label}{/if}
    </ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
