<script lang="ts">
  import type { Account } from '$lib/api/account.js';
  import ChevronIcon from '$lib/components/ui/ChevronIcon.svelte';
  import { Check, Lock } from '@lucide/svelte';
  import AccountDescriptionTooltip from './AccountDescriptionTooltip.svelte';
  import Self from './CoaTreeNode.svelte';

  interface TreeNode {
    account: Account;
    children: TreeNode[];
  }

  interface Props {
    node: TreeNode;
    depth?: number;
    collapsedAccounts?: string[];
    onToggle?: (id: string) => void;
    onSelect?: (a: Account) => void;
  }

  let { node, depth = 0, onSelect, collapsedAccounts = [], onToggle }: Props = $props();

  const padLeft = $derived(`${0.5 + depth * 1.25}rem`);
  const isParent = $derived(node.children.length > 0);
  let locallyExpanded = $state(true);
  const expanded = $derived(
    onToggle ? !collapsedAccounts.includes(node.account.id) : locallyExpanded,
  );

  function toggle(e: Event) {
    e.stopPropagation();
    if (onToggle) onToggle(node.account.id);
    else locallyExpanded = !locallyExpanded;
  }
</script>

<AccountDescriptionTooltip
  anchor={`#account-name-${node.account.id}`}
  description={node.account.description}
>
  {#snippet trigger(props)}
    <button
      {...props}
      type="button"
      data-return-row={`accounts:${node.account.id}`}
      class="grid w-full grid-cols-[1fr_8rem_5rem_3.5rem_3.5rem_6rem] items-center gap-2 border-t border-border-soft py-1.5 text-left text-sm hover:bg-page-bg"
      style:padding-left={padLeft}
      onclick={() => onSelect?.(node.account)}
      aria-label={`${node.account.code} ${node.account.name}. ${node.account.description ?? 'Deskripsi akun belum diisi.'}`}
    >
      <span class="flex min-w-0 items-center gap-2">
        {#if isParent}
          <span
            role="button"
            tabindex="-1"
            class="flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs text-text-muted hover:bg-page-bg"
            onclick={toggle}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') toggle(e);
            }}
            aria-label={expanded ? 'Tutup' : 'Buka'}
          >
            <ChevronIcon open={expanded} collapsed="right" class="h-4 w-4" />
          </span>
        {:else}
          <span class="w-5 shrink-0" aria-hidden="true"></span>
        {/if}
        {#if node.account.is_fake}
          <span
            class="h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted/60"
            title="Akun hasil import fake data"
            aria-label="Akun fake"
          ></span>
        {/if}
        <span class="font-mono text-xs text-text-muted">{node.account.code}</span>
        {#if node.account.is_system}
          <span
            class="inline-flex text-xs text-info"
            title="Akun wajib sistem"
            aria-label="Akun wajib sistem"><Lock class="h-3.5 w-3.5" aria-hidden="true" /></span
          >
        {/if}
        <span id={`account-name-${node.account.id}`} class="inline-block max-w-full">
          <span
            class="block truncate {node.account.is_active
              ? isParent
                ? 'font-semibold text-text-strong'
                : ''
              : 'text-text-muted'}"
          >
            {node.account.name}
          </span>
          {#if !node.account.is_active}
            <span class="block text-xs text-text-muted">Tidak aktif</span>
          {/if}
        </span>
      </span>
      <span class="capitalize text-xs text-text-muted">{node.account.type}</span>
      <span class="capitalize text-xs">
        <span
          class="ak-pill {node.account.normal_balance === 'debit'
            ? 'bg-info-light text-info'
            : 'bg-warning-light text-warning'}"
        >
          {node.account.normal_balance}
        </span>
      </span>
      <span class="text-center text-xs"
        >{#if node.account.is_postable}<Check class="mx-auto h-3.5 w-3.5" aria-hidden="true" /><span
            class="sr-only">Ya</span
          >{:else}—{/if}</span
      >
      <span class="text-center text-xs"
        >{#if node.account.is_active}<Check class="mx-auto h-3.5 w-3.5" aria-hidden="true" /><span
            class="sr-only">Ya</span
          >{:else}—{/if}</span
      >
      <span class="text-center text-xs">
        <span
          class="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold {node
            .account.availability === 'both'
            ? 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white'
            : node.account.availability === 'intern'
              ? 'bg-paid-light text-paid'
              : 'bg-[#fff0b8] text-[#8a5a00]'}"
        >
          {node.account.availability === 'both'
            ? 'Intern & Fiskal'
            : node.account.availability === 'intern'
              ? 'Intern'
              : 'Fiskal'}
        </span>
      </span>
    </button>
  {/snippet}
</AccountDescriptionTooltip>

{#if expanded && isParent}
  {#each node.children as child (child.account.id)}
    <Self node={child} depth={depth + 1} {onSelect} {collapsedAccounts} {onToggle} />
  {/each}
{/if}
