<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    open: boolean;
    title: string;
    description?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
    dismissible?: boolean;
    closeOnEscape?: boolean;
    closeOnOutsideClick?: boolean;
    hideTitle?: boolean;
    testId?: string;
    class?: string;
    onClose: () => void;
    children: Snippet;
    actions?: Snippet;
    footer?: Snippet;
  }

  let {
    open,
    title,
    description,
    size = 'md',
    dismissible = true,
    closeOnEscape = true,
    closeOnOutsideClick = true,
    hideTitle = false,
    testId,
    class: className = '',
    onClose,
    children,
    actions,
    footer,
  }: Props = $props();

  const widths = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-5xl',
  };
</script>

<Dialog.Root
  bind:open={
    () => open,
    (next) => {
      if (!next && dismissible) onClose();
    }
  }
>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-50 bg-black/30" />
    <Dialog.Content
      data-testid={testId}
      interactOutsideBehavior={dismissible && closeOnOutsideClick ? 'close' : 'ignore'}
      escapeKeydownBehavior={dismissible && closeOnEscape ? 'close' : 'ignore'}
      class="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-card-bg shadow-lg focus:outline-none {widths[
        size
      ]} {className}"
    >
      <div class={hideTitle ? 'sr-only' : 'flex items-start justify-between gap-4 px-6 pt-6'}>
        <div class="min-w-0">
          <Dialog.Title class="text-lg font-bold text-text-strong">{title}</Dialog.Title>
          {#if description}
            <Dialog.Description class="mt-1 text-sm text-text-muted"
              >{description}</Dialog.Description
            >
          {/if}
        </div>
        {#if actions}
          <div class="flex shrink-0 items-center gap-2">{@render actions()}</div>
        {/if}
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {@render children()}
      </div>
      {#if footer}
        <div class="flex justify-end gap-3 border-t border-border-soft px-6 py-4">
          {@render footer()}
        </div>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
