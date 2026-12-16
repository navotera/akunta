<script lang="ts">
  import { goto } from '$app/navigation';
  import { Command, Dialog } from 'bits-ui';
  import { can, canVisitWorkspacePage } from '$lib/stores/permissions.svelte.js';
  import { accountApi, type Account } from '$lib/api/account.js';
  import { templateApi, type JournalTemplateSummary } from '$lib/api/template.js';
  import { periodApi, type Period } from '$lib/api/period.js';
  import { formatDate } from '$lib/utils/date.js';
  import { Search } from '@lucide/svelte';
  import { PAGE_ICONS, type LucideIcon } from '$lib/config/page-icons.js';

  interface Item {
    id: string;
    label: string;
    sub?: string;
    href: string;
    icon: LucideIcon;
    group: string;
  }

  const PAGES: Item[] = [
    {
      id: 'p:dashboard',
      label: 'Dashboard',
      href: '/dashboard',
      icon: PAGE_ICONS.dashboard,
      group: 'Halaman',
    },
    {
      id: 'p:journals',
      label: 'Jurnal',
      href: '/journals',
      icon: PAGE_ICONS.journals,
      group: 'Halaman',
    },
    {
      id: 'p:journal-new',
      label: 'Buat Jurnal',
      sub: 'Tambah jurnal baru',
      href: '/journals/new',
      icon: PAGE_ICONS.newJournal,
      group: 'Halaman',
    },
    {
      id: 'p:recurring',
      label: 'Jurnal Berulang',
      href: '/jurnal-berulang',
      icon: PAGE_ICONS.recurringJournals,
      group: 'Halaman',
    },
    {
      id: 'p:akun',
      label: 'Bagan Akun',
      href: '/akun',
      icon: PAGE_ICONS.accounts,
      group: 'Halaman',
    },
    {
      id: 'p:periode',
      label: 'Periode',
      href: '/periode',
      icon: PAGE_ICONS.periods,
      group: 'Halaman',
    },
    {
      id: 'p:template',
      label: 'Template Jurnal',
      href: '/template-jurnal',
      icon: PAGE_ICONS.journalTemplates,
      group: 'Halaman',
    },
    {
      id: 'p:tb',
      label: 'Neraca Saldo',
      href: '/laporan/neraca-saldo',
      icon: PAGE_ICONS.trialBalance,
      group: 'Laporan',
    },
    {
      id: 'p:is',
      label: 'Laba Rugi',
      href: '/laporan/laba-rugi',
      icon: PAGE_ICONS.incomeStatement,
      group: 'Laporan',
    },
    {
      id: 'p:bs',
      label: 'Neraca',
      href: '/laporan/neraca',
      icon: PAGE_ICONS.balanceSheet,
      group: 'Laporan',
    },
    {
      id: 'p:gl',
      label: 'Buku Besar',
      href: '/laporan/buku-besar',
      icon: PAGE_ICONS.generalLedger,
      group: 'Laporan',
    },
    {
      id: 'p:bp',
      label: 'Buku Pembantu',
      href: '/laporan/buku-pembantu',
      icon: PAGE_ICONS.subsidiaryLedger,
      group: 'Laporan',
    },
  ];

  let { open = $bindable(false) } = $props<{ open?: boolean }>();

  let query = $state('');
  let dynamic = $state<Item[]>([]);
  let loading = $state(false);

  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let inflight = 0;

  $effect(() => {
    if (open) {
      query = '';
      dynamic = [];
    }
  });

  function fuzzy(s: string, q: string): boolean {
    if (!q) return true;
    const a = s.toLowerCase();
    const b = q.toLowerCase();
    let i = 0;
    for (const ch of a) {
      if (ch === b[i]) i++;
      if (i === b.length) return true;
    }
    return false;
  }

  const filteredPages = $derived(
    PAGES.filter(
      (p) =>
        canVisitWorkspacePage(p.href) &&
        (fuzzy(p.label, query) || (p.sub ? fuzzy(p.sub, query) : false)),
    ),
  );

  $effect(() => {
    const q = query.trim();
    if (debounceTimer) clearTimeout(debounceTimer);
    if (q.length < 2) {
      dynamic = [];
      loading = false;
      return;
    }
    loading = true;
    const ticket = ++inflight;
    debounceTimer = setTimeout(async () => {
      try {
        const [accounts, templates, periods] = await Promise.all([
          can('account.read') ? accountApi.list(q).catch(() => [] as Account[]) : [],
          can('template.read')
            ? templateApi.list(20).catch(() => [] as JournalTemplateSummary[])
            : [],
          can('period.read') ? periodApi.list().catch(() => [] as Period[]) : [],
        ]);
        if (ticket !== inflight) return;
        const items: Item[] = [];
        for (const a of accounts.slice(0, 8)) {
          items.push({
            id: `a:${a.id}`,
            label: `${a.code} — ${a.name}`,
            sub: a.type,
            href: `/akun?focus=${encodeURIComponent(a.id)}`,
            icon: PAGE_ICONS.accounts,
            group: 'Akun',
          });
        }
        for (const t of templates.filter((t) => fuzzy(`${t.code} ${t.name}`, q)).slice(0, 6)) {
          items.push({
            id: `t:${t.id}`,
            label: `${t.code} — ${t.name}`,
            sub: t.description ?? undefined,
            href: `/template-jurnal?focus=${encodeURIComponent(t.id)}`,
            icon: PAGE_ICONS.journalTemplates,
            group: 'Template',
          });
        }
        for (const p of periods.filter((p) => fuzzy(p.name, q)).slice(0, 6)) {
          items.push({
            id: `pe:${p.id}`,
            label: p.name,
            sub: `${formatDate(p.start_date)} → ${formatDate(p.end_date)} · ${p.status}`,
            href: `/periode?focus=${encodeURIComponent(p.id)}`,
            icon: PAGE_ICONS.periods,
            group: 'Periode',
          });
        }
        dynamic = items;
      } finally {
        if (ticket === inflight) loading = false;
      }
    }, 200);
  });

  const all = $derived<Item[]>([
    ...filteredPages,
    ...dynamic.filter((item) => canVisitWorkspacePage(item.href)),
  ]);

  const grouped = $derived.by(() => {
    const map = new Map<string, Item[]>();
    for (const it of all) {
      if (!map.has(it.group)) map.set(it.group, []);
      map.get(it.group)!.push(it);
    }
    return [...map.entries()].map(([group, items]) => ({ group, items }));
  });

  function pick(item: Item) {
    open = false;
    goto(item.href);
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Portal>
    <Dialog.Overlay class="fixed inset-0 z-[90] bg-black/40" />
    <Dialog.Content
      class="fixed left-1/2 top-[12vh] z-[90] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-border-default bg-card-bg shadow-2xl focus:outline-none"
      aria-label="Pencarian cepat"
      data-testid="command-palette"
    >
      <Dialog.Title class="sr-only">Pencarian cepat</Dialog.Title>
      <Command.Root shouldFilter={false} loop label="Pencarian">
        <div class="flex items-center gap-2 border-b border-border-default px-4 py-3">
          <Search class="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
          <Command.Input
            bind:value={query}
            placeholder="Cari halaman, akun, template, periode…"
            class="flex-1 bg-transparent text-sm text-text-strong placeholder:text-text-muted focus:outline-none"
            autocomplete="off"
            spellcheck="false"
            aria-label="Pencarian"
          />
          {#if loading}
            <span class="text-xs text-text-muted">…</span>
          {/if}
          <kbd
            class="rounded border border-border-soft bg-page-bg px-1.5 py-0.5 text-[0.65rem] font-medium text-text-muted"
            >Esc</kbd
          >
        </div>

        <Command.List class="max-h-[55vh] overflow-y-auto py-1">
          <Command.Viewport>
            <Command.Empty class="px-4 py-6 text-center text-sm text-text-muted">
              {query.trim().length === 0 ? 'Mulai mengetik untuk mencari…' : 'Tidak ada hasil.'}
            </Command.Empty>
            {#each grouped as g (g.group)}
              <Command.Group value={g.group}>
                <Command.GroupHeading
                  class="px-4 pb-1 pt-2 text-[0.65rem] font-semibold uppercase tracking-wider text-text-muted"
                >
                  {g.group}
                </Command.GroupHeading>
                <Command.GroupItems>
                  {#each g.items as it (it.id)}
                    <Command.Item
                      value={it.id}
                      onSelect={() => pick(it)}
                      class="group flex cursor-pointer items-center gap-3 px-4 py-2 text-left text-sm text-text-default outline-none data-[selected]:bg-primary-light data-[selected]:text-primary-active"
                    >
                      <span
                        class="flex h-6 w-6 items-center justify-center text-text-muted"
                        aria-hidden="true"><it.icon class="h-4 w-4" aria-hidden="true" /></span
                      >
                      <span class="min-w-0 flex-1">
                        <span class="block truncate font-medium">{it.label}</span>
                        {#if it.sub}
                          <span class="block truncate text-xs text-text-muted">{it.sub}</span>
                        {/if}
                      </span>
                      <span class="hidden text-xs text-text-muted group-data-[selected]:inline"
                        >↵</span
                      >
                    </Command.Item>
                  {/each}
                </Command.GroupItems>
              </Command.Group>
            {/each}
          </Command.Viewport>
        </Command.List>
      </Command.Root>

      <div
        class="flex items-center justify-between border-t border-border-default bg-page-bg/60 px-4 py-2 text-[0.7rem] text-text-muted"
      >
        <span class="flex items-center gap-3">
          <span
            ><kbd class="rounded border border-border-soft bg-card-bg px-1 py-0.5">↑</kbd><kbd
              class="ml-0.5 rounded border border-border-soft bg-card-bg px-1 py-0.5">↓</kbd
            > navigasi</span
          >
          <span
            ><kbd class="rounded border border-border-soft bg-card-bg px-1 py-0.5">↵</kbd> buka</span
          >
        </span>
        <span
          ><kbd class="rounded border border-border-soft bg-card-bg px-1 py-0.5">Ctrl</kbd>/<kbd
            class="rounded border border-border-soft bg-card-bg px-1 py-0.5">⌘</kbd
          >+<kbd class="rounded border border-border-soft bg-card-bg px-1 py-0.5">K</kbd></span
        >
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
