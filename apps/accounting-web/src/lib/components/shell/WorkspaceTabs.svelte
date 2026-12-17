<script lang="ts">
  import { tick } from 'svelte';
  import { ContextMenu } from 'bits-ui';
  import {
    ArrowLeft,
    ArrowLeftToLine,
    ArrowRight,
    ArrowRightToLine,
    CircleX,
    Copy,
    ExternalLink,
    Pin,
    PinOff,
    Undo2,
    X,
  } from '@lucide/svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import {
    closeWorkspaceTabs,
    ensureWorkspaceTab,
    hasRecentlyClosedTab,
    isWorkspaceHref,
    moveWorkspaceTab,
    persistWorkspace,
    setWorkspaceTabPinned,
    takeRecentlyClosedTab,
    workspace,
    type WorkspaceTab,
  } from '$lib/stores/workspace.svelte.js';
  import { toast } from '$lib/stores/toast.svelte.js';

  function currentHref(): string {
    return `${$page.url.pathname}${$page.url.search}`;
  }

  let tabsScroll: HTMLDivElement;

  /** The active tab moves to the front of the unpinned tabs; pinned tabs keep their place. */
  function keepActiveTabFirst() {
    const activeIndex = workspace.tabs.findIndex((tab) => tab.href === currentHref());
    const activeTab = workspace.tabs[activeIndex];
    if (!activeTab || activeTab.pinned) return;
    const firstUnpinned = workspace.tabs.findIndex((tab) => !tab.pinned);
    if (activeIndex <= firstUnpinned) return;

    const others = workspace.tabs.filter((tab) => tab !== activeTab);
    workspace.tabs = [...others.slice(0, firstUnpinned), activeTab, ...others.slice(firstUnpinned)];
    persistWorkspace();
  }

  $effect(() => {
    $page.url.pathname;
    $page.url.search;
    if (
      workspace.initialized &&
      !workspace.switching &&
      workspace.activeHref === currentHref() &&
      isWorkspaceHref(currentHref())
    ) {
      keepActiveTabFirst();
      void tick().then(() =>
        tabsScroll
          ?.querySelector('[aria-selected="true"]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      );
    }
  });

  function activate(href: string) {
    if (href !== currentHref()) void goto(href);
  }

  /** Closes the given tabs; when the active tab closes, the next tab to its right opens. */
  async function closeTabs(hrefs: string[]) {
    const closing = new Set(hrefs);
    if (!workspace.tabs.some((tab) => closing.has(tab.href))) return;
    const current = currentHref();
    const remaining = workspace.tabs.filter((tab) => !closing.has(tab.href));

    if (closing.has(current) && remaining.length > 0) {
      const index = workspace.tabs.findIndex((tab) => tab.href === current);
      const nextTab =
        workspace.tabs.slice(index + 1).find((tab) => !closing.has(tab.href)) ?? remaining.at(-1);
      if (nextTab) await goto(nextTab.href);
    }

    closeWorkspaceTabs(closing);
    if (workspace.tabs.length === 0) workspace.emptyAt = current;
    persistWorkspace(currentHref());
  }

  function closeOtherTabs() {
    const active = workspace.tabs.find((tab) => tab.href === currentHref());
    if (!active) return;
    void closeTabs(
      workspace.tabs.filter((tab) => tab !== active && !tab.pinned).map((tab) => tab.href),
    );
  }

  async function reopenClosedTab() {
    const href = takeRecentlyClosedTab();
    if (!href) return;
    workspace.emptyAt = null;
    ensureWorkspaceTab(href);
    persistWorkspace(href);
    if (href !== currentHref()) await goto(href);
  }

  function absoluteUrl(href: string): string {
    return new URL(href, window.location.origin).toString();
  }

  async function copyLink(href: string) {
    const url = absoluteUrl(href);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        // Plain-http hosts (e.g. a LAN or Tailscale IP) have no Clipboard API.
        const field = document.createElement('textarea');
        field.value = url;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.append(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('copy failed');
      }
      toast.success('Tautan disalin');
    } catch {
      toast.error('Tautan tidak dapat disalin');
    }
  }

  function openInBrowserTab(href: string) {
    window.open(absoluteUrl(href), '_blank', 'noopener');
  }

  // Bulk closes leave pinned tabs open, like VS Code.
  function unpinnedHrefs(tabs: WorkspaceTab[]): string[] {
    return tabs.filter((tab) => !tab.pinned).map((tab) => tab.href);
  }

  const itemClass =
    'flex w-full cursor-pointer select-none items-center gap-2 px-3 py-1.5 text-left text-sm text-text-default outline-none data-[highlighted]:bg-page-bg data-[disabled]:cursor-default data-[disabled]:opacity-45';
</script>

<div class="ak-workspace-tabs" role="tablist" aria-label="Tab halaman yang terbuka">
  <div class="ak-workspace-tabs__scroll" bind:this={tabsScroll}>
    {#each workspace.tabs as tab, index (tab.href)}
      {@const active = tab.href === currentHref()}
      {@const left = workspace.tabs.slice(0, index)}
      {@const right = workspace.tabs.slice(index + 1)}
      {@const others = [...left, ...right]}
      {@const neighbourLeft = workspace.tabs[index - 1]}
      {@const neighbourRight = workspace.tabs[index + 1]}
      <ContextMenu.Root>
        <ContextMenu.Trigger
          class="ak-workspace-tab {active ? 'is-active' : ''} {tab.pinned ? 'is-pinned' : ''}"
          role="tab"
          aria-selected={active}
          tabindex={0}
          data-testid="workspace-tab"
          onclick={() => activate(tab.href)}
          onmousedown={(event: MouseEvent) => {
            if (event.button === 1) event.preventDefault();
          }}
          onauxclick={(event: MouseEvent) => {
            if (event.button === 1) void closeTabs([tab.href]);
          }}
          onkeydown={(event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              activate(tab.href);
            }
          }}
        >
          <tab.icon class="ak-workspace-tab__icon h-3.5 w-3.5" aria-hidden="true" />
          <span class="ak-workspace-tab__label">{tab.label}</span>
          {#if tab.pinned}
            <button
              type="button"
              class="ak-workspace-tab__close"
              aria-label={`Lepas sematan ${tab.label}`}
              title="Lepas sematan"
              onclick={(event) => {
                event.stopPropagation();
                setWorkspaceTabPinned(tab.href, false);
              }}><Pin class="h-3 w-3" aria-hidden="true" /></button
            >
          {:else}
            <button
              type="button"
              class="ak-workspace-tab__close"
              aria-label={`Tutup ${tab.label}`}
              onclick={(event) => {
                event.stopPropagation();
                void closeTabs([tab.href]);
              }}><X class="h-3.5 w-3.5" aria-hidden="true" /></button
            >
          {/if}
        </ContextMenu.Trigger>

        <ContextMenu.Portal>
          <ContextMenu.Content
            class="z-[70] w-60 overflow-hidden rounded-md border border-border-default bg-card-bg py-1 shadow-lg"
            data-testid="workspace-tab-menu"
          >
            <ContextMenu.Item class={itemClass} onSelect={() => closeTabs([tab.href])}>
              <X class="h-4 w-4" aria-hidden="true" /> Tutup
            </ContextMenu.Item>
            <ContextMenu.Item
              class={itemClass}
              disabled={unpinnedHrefs(others).length === 0}
              onSelect={() => closeTabs(unpinnedHrefs(others))}
            >
              <CircleX class="h-4 w-4" aria-hidden="true" /> Tutup lainnya
            </ContextMenu.Item>
            <ContextMenu.Item
              class={itemClass}
              disabled={unpinnedHrefs(left).length === 0}
              onSelect={() => closeTabs(unpinnedHrefs(left))}
            >
              <ArrowLeftToLine class="h-4 w-4" aria-hidden="true" /> Tutup tab di kiri
            </ContextMenu.Item>
            <ContextMenu.Item
              class={itemClass}
              disabled={unpinnedHrefs(right).length === 0}
              onSelect={() => closeTabs(unpinnedHrefs(right))}
            >
              <ArrowRightToLine class="h-4 w-4" aria-hidden="true" /> Tutup tab di kanan
            </ContextMenu.Item>
            <ContextMenu.Item
              class="{itemClass} text-danger"
              disabled={unpinnedHrefs(workspace.tabs).length === 0}
              onSelect={() => closeTabs(unpinnedHrefs(workspace.tabs))}
            >
              <CircleX class="h-4 w-4" aria-hidden="true" /> Tutup semua
            </ContextMenu.Item>

            <ContextMenu.Separator class="my-1 h-px bg-border-soft" />

            <ContextMenu.Item
              class={itemClass}
              disabled={!neighbourLeft || Boolean(neighbourLeft.pinned) !== Boolean(tab.pinned)}
              onSelect={() => moveWorkspaceTab(tab.href, -1)}
            >
              <ArrowLeft class="h-4 w-4" aria-hidden="true" /> Pindah ke kiri
            </ContextMenu.Item>
            <ContextMenu.Item
              class={itemClass}
              disabled={!neighbourRight || Boolean(neighbourRight.pinned) !== Boolean(tab.pinned)}
              onSelect={() => moveWorkspaceTab(tab.href, 1)}
            >
              <ArrowRight class="h-4 w-4" aria-hidden="true" /> Pindah ke kanan
            </ContextMenu.Item>

            <ContextMenu.Separator class="my-1 h-px bg-border-soft" />

            <ContextMenu.Item
              class={itemClass}
              disabled={!hasRecentlyClosedTab()}
              onSelect={reopenClosedTab}
            >
              <Undo2 class="h-4 w-4" aria-hidden="true" /> Buka lagi tab yang ditutup
            </ContextMenu.Item>
            <ContextMenu.Item
              class={itemClass}
              onSelect={() => setWorkspaceTabPinned(tab.href, !tab.pinned)}
            >
              {#if tab.pinned}
                <PinOff class="h-4 w-4" aria-hidden="true" /> Lepas sematan
              {:else}
                <Pin class="h-4 w-4" aria-hidden="true" /> Sematkan tab
              {/if}
            </ContextMenu.Item>
            <ContextMenu.Item class={itemClass} onSelect={() => copyLink(tab.href)}>
              <Copy class="h-4 w-4" aria-hidden="true" /> Salin tautan
            </ContextMenu.Item>
            <ContextMenu.Item class={itemClass} onSelect={() => openInBrowserTab(tab.href)}>
              <ExternalLink class="h-4 w-4" aria-hidden="true" /> Buka di tab browser baru
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    {/each}
  </div>
  <button
    type="button"
    class="ak-workspace-tabs__action"
    onclick={closeOtherTabs}
    title="Tutup tab lain">Tutup lainnya</button
  >
</div>
