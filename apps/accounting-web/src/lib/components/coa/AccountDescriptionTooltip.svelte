<script lang="ts">
  import type { Snippet } from 'svelte';
  import Tooltip from '$lib/components/ui/Tooltip.svelte';

  interface Props {
    /** Selector of the account name, so the tooltip sits next to it and not the whole row. */
    anchor: string;
    description: string | null;
    trigger: Snippet<[Record<string, unknown>]>;
  }

  let { anchor, description, trigger }: Props = $props();
</script>

<Tooltip {trigger} {anchor} side="right" class="w-80" testId="account-description-tooltip">
  {description ?? 'Deskripsi akun belum diisi.'}
</Tooltip>
