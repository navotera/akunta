<script lang="ts" module>
  export interface ComboOption {
    id: string;
    label: string;
    /** Optional secondary text rendered muted on the right (e.g. category, hint). */
    sublabel?: string | null;
    /** Optional leading code/badge rendered monospace on the left. */
    code?: string | null;
    /** Optional muted tag rendered far right (e.g. "PARENT", "GLOBAL"). */
    tag?: string | null;
    /** Optional value rendered at the far right of the option row. */
    trailing?: string | number | null;
    /** Accounting journal scope shown as a badge on account options. */
    availability?: 'intern' | 'fiskal' | 'both' | null;
    /** True when the option still belongs to the removable demo dataset. */
    isFake?: boolean;
    isInactive?: boolean;
    disabled?: boolean;
  }
</script>

<script lang="ts">
  import { Combobox } from 'bits-ui';

  interface Props {
    options: ComboOption[];
    value: string;
    placeholder?: string;
    emptyText?: string;
    selectedLabel?: string;
    maxResults?: number;
    onSelect: (id: string) => void;
    /** Test-id forwarded to the trigger button for E2E hooks. */
    testId?: string;
    /** Server-side search: options are already filtered, called with the query on open and input. */
    onSearch?: (query: string) => void;
    /** Shown instead of the options while a server-side search is running. */
    loadingText?: string | null;
    disabled?: boolean;
    /** Adds a leading option that clears the selection by calling onSelect(''). */
    noneLabel?: string | null;
  }

  let {
    options,
    value,
    placeholder = 'Cari…',
    emptyText = 'Tidak ditemukan.',
    selectedLabel = '',
    maxResults = 50,
    onSelect,
    testId,
    onSearch,
    loadingText = null,
    disabled = false,
    noneLabel = null,
  }: Props = $props();

  const NONE = '\u0000none';

  let open = $state(false);
  let query = $state('');
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);

  const selected = $derived(options.find((o) => o.id === value) ?? null);
  const display = $derived(
    selected
      ? selected.code
        ? `${selected.code} — ${selected.label}`
        : selected.label
      : value
        ? selectedLabel
        : '',
  );

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const pool =
      q && !onSearch
        ? options.filter((o) =>
            `${o.code ?? ''} ${o.label} ${o.sublabel ?? ''}`.toLowerCase().includes(q),
          )
        : options;
    return pool.slice(0, maxResults);
  });

  $effect(() => {
    if (open) inputEl?.focus();
  });

  function onOpenChange(next: boolean) {
    if (!next) return;
    query = '';
    onSearch?.('');
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !noneLabel && !filtered.some((o) => !o.disabled)) e.preventDefault();
  }
</script>

<Combobox.Root
  type="single"
  {value}
  bind:open
  inputValue={query}
  allowDeselect={false}
  {disabled}
  {onOpenChange}
  onValueChange={(id) => {
    if (id === NONE) onSelect('');
    else if (id) onSelect(id);
  }}
>
  <Combobox.Trigger
    bind:ref={triggerEl}
    data-testid={testId}
    class="ak-form-control relative inline-flex h-9 w-full min-w-0 items-center rounded-md border border-border-default bg-card-bg pl-3 pr-8 text-left text-sm focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-page-bg {display &&
    !selected?.isInactive
      ? 'text-text-default'
      : 'text-text-muted'}"
  >
    <span class="min-w-0 flex-1 truncate">{display || placeholder}</span>
    {#if selected?.isInactive}
      <span class="ml-2 shrink-0 text-xs">Tidak aktif</span>
    {/if}
    <svg
      class="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg
    >
  </Combobox.Trigger>
  <Combobox.Portal>
    <Combobox.Content
      customAnchor={triggerEl}
      sideOffset={4}
      collisionPadding={16}
      onInteractOutside={(e) => {
        if (triggerEl?.contains(e.target as Node)) e.preventDefault();
      }}
      class="z-[100] flex max-h-[min(18rem,var(--bits-combobox-content-available-height))] w-[max(var(--bits-combobox-anchor-width),20rem)] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-md border border-border-default bg-card-bg shadow-lg"
    >
      <div class="border-b border-border-soft p-2">
        <Combobox.Input
          bind:ref={inputEl}
          {placeholder}
          onkeydown={onKeydown}
          oninput={(e) => {
            query = e.currentTarget.value;
            onSearch?.(query);
          }}
          class="h-8 w-full rounded-md border border-border-default bg-card-bg px-2 text-sm text-text-default focus:border-primary focus:outline-none"
        />
      </div>
      <Combobox.Viewport class="overflow-y-auto py-1">
        {#if loadingText}
          <div class="px-2.5 py-3 text-center text-xs text-text-muted">{loadingText}</div>
        {:else}
          {#if noneLabel}
            <Combobox.Item
              value={NONE}
              label={noneLabel}
              class="flex cursor-pointer select-none items-center px-2.5 py-1.5 text-left text-sm text-text-muted outline-none data-[highlighted]:bg-page-bg"
              >{noneLabel}</Combobox.Item
            >
          {/if}
          {#each filtered as o (o.id)}
            <Combobox.Item
              value={o.id}
              label={o.label}
              disabled={o.disabled}
              aria-disabled={o.disabled || undefined}
              title={o.isInactive
                ? 'Aktifkan akun melalui Bagan Akun sebelum digunakan.'
                : undefined}
              class="flex cursor-pointer select-none items-center gap-2 px-2.5 py-1.5 text-left text-sm outline-none data-[highlighted]:bg-page-bg {o.isInactive
                ? 'bg-page-bg text-text-muted'
                : 'text-text-default data-[selected]:font-semibold data-[selected]:text-primary'} {o.disabled
                ? o.isInactive
                  ? 'cursor-not-allowed'
                  : 'cursor-not-allowed opacity-50'
                : ''}"
            >
              {#if o.isFake}
                <span
                  class="h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted/60"
                  title="Akun hasil import fake data"
                  aria-label="Akun fake"
                ></span>
              {:else}
                <span class="h-1.5 w-1.5 shrink-0" aria-hidden="true"></span>
              {/if}
              {#if o.code}
                <span class="font-mono text-xs text-text-muted w-14 shrink-0">{o.code}</span>
              {/if}
              <span class="min-w-0 flex-1">
                <span class="block truncate">{o.label}</span>
                {#if o.isInactive}
                  <span class="block text-xs text-text-muted">Tidak aktif</span>
                {/if}
              </span>
              {#if o.sublabel}
                <span class="text-xs text-text-muted truncate">{o.sublabel}</span>
              {/if}
              {#if o.availability}
                <span
                  class="ml-auto inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold {o.isInactive
                    ? 'bg-page-bg text-text-muted'
                    : o.availability === 'fiskal'
                      ? 'bg-[#fff0b8] text-[#8a5a00]'
                      : o.availability === 'intern'
                        ? 'bg-paid-light text-paid'
                        : 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white'}"
                  >{o.availability === 'fiskal'
                    ? 'Fiskal'
                    : o.availability === 'intern'
                      ? 'Intern'
                      : 'Intern & Fiskal'}</span
                >
              {/if}
              {#if o.tag}
                <span class="ml-auto text-[0.6rem] uppercase tracking-wider text-text-muted"
                  >{o.tag}</span
                >
              {/if}
              {#if o.trailing !== undefined && o.trailing !== null}
                <span class="ml-auto shrink-0 pl-3 text-xs tabular-nums text-text-muted"
                  >{o.trailing}</span
                >
              {/if}
            </Combobox.Item>
          {:else}
            <div class="px-2.5 py-3 text-center text-xs text-text-muted">{emptyText}</div>
          {/each}
        {/if}
      </Combobox.Viewport>
    </Combobox.Content>
  </Combobox.Portal>
</Combobox.Root>
