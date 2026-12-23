<script lang="ts">
  import { Tooltip } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    /** Renders the element that shows the tooltip; spread the given props on it. */
    trigger: Snippet<[Record<string, unknown>]>;
    children: Snippet;
    /** Position against this element (CSS selector) instead of the trigger. */
    anchor?: string;
    side?: 'top' | 'right' | 'bottom' | 'left';
    align?: 'start' | 'center' | 'end';
    class?: string;
    testId?: string;
  }

  let {
    trigger,
    children,
    anchor,
    side = 'bottom',
    align = 'center',
    class: className = '',
    testId,
  }: Props = $props();

  // The trigger is a container, not a button: it opens when something inside it gets focus
  // and must not become a tab stop itself.
  function containerProps(props: Record<string, unknown>): Record<string, unknown> {
    const { onfocus, onblur, ...rest } = props;
    delete rest.type;
    delete rest.tabindex;
    return { ...rest, onfocusin: onfocus, onfocusout: onblur };
  }
</script>

<Tooltip.Provider delayDuration={0} disableHoverableContent>
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        {@render trigger(containerProps(props))}
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content
        customAnchor={anchor ?? null}
        {side}
        {align}
        sideOffset={8}
        collisionPadding={8}
        role="tooltip"
        data-testid={testId}
        class="pointer-events-none z-[70] max-w-[min(24rem,calc(100vw-1rem))] rounded-md border border-border-default bg-card-bg px-3 py-2 text-left text-xs font-normal leading-5 text-text-default shadow-lg {className}"
      >
        {@render children()}
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
</Tooltip.Provider>
