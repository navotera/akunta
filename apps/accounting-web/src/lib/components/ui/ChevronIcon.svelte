<script lang="ts">
  import { ChevronDown, ChevronRight } from '@lucide/svelte';

  interface Props {
    open?: boolean;
    collapsed?: 'right' | 'down';
    class?: string;
  }

  let { open = false, collapsed = 'down', class: className = 'h-3.5 w-3.5' }: Props = $props();

  const rotation = $derived(
    collapsed === 'right' ? (open ? 'rotate-90' : '') : open ? 'rotate-180' : '',
  );
</script>

{#if collapsed === 'right'}
  <ChevronRight
    class="shrink-0 transition-transform {rotation} {className}"
    strokeWidth={2}
    aria-hidden="true"
  />
{:else}
  <ChevronDown
    class="shrink-0 transition-transform {rotation} {className}"
    strokeWidth={2}
    aria-hidden="true"
  />
{/if}
