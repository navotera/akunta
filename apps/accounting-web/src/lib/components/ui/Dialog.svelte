<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    open: boolean;
    title: string;
    description?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    dismissible?: boolean;
    testId?: string;
    class?: string;
    onClose: () => void;
    children: Snippet;
    footer?: Snippet;
  }

  let {
    open,
    title,
    description,
    size = 'md',
    dismissible = true,
    testId,
    class: className = '',
    onClose,
    children,
    footer,
  }: Props = $props();

  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
</script>

<Dialog.Root
  {open}
  onOpenChange={(next) => {
    if (!next && dismissible) onClose();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-50 bg-black/30" />
    <Dialog.Content
      data-testid={testId}
      interactOutsideBehavior={dismissible ? 'close' : 'ignore'}
      escapeKeydownBehavior={dismissible ? 'close' : 'ignore'}
      class="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-card-bg shadow-lg focus:outline-none {widths[
        size
      ]} {className}"
    >
      <div class="px-6 pt-6">
        <Dialog.Title class="text-lg font-bold text-text-strong">{title}</Dialog.Title>
        {#if description}
          <Dialog.Description class="mt-1 text-sm text-text-muted">{description}</Dialog.Description
          >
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
