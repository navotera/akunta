<script lang="ts">
  import { accountApi, type Account, type AccountJournalMode } from '$lib/api/account.js';
  import Combobox, { type ComboOption } from './Combobox.svelte';

  interface Props {
    tenantSlug?: string | null;
    value: string;
    placeholder?: string;
    onSelect: (id: string) => void;
    journalMode?: AccountJournalMode;
    testId?: string;
  }

  let {
    tenantSlug,
    value,
    placeholder = 'Cari akun dari COA…',
    onSelect,
    journalMode = 'internal',
    testId,
  }: Props = $props();

  let accounts = $state<Account[]>([]);
  let selectedAccount = $state<Account | null>(null);
  let loading = $state(false);
  let searchTimer: number | undefined;
  let searchRequest = 0;

  const selectableAvailability = $derived(journalMode === 'fiscal' ? 'fiskal' : 'intern');
  const options = $derived<ComboOption[]>(
    accounts.map((account) => ({
      id: account.id,
      label: account.name,
      code: account.code,
      availability: account.availability === 'both' ? null : account.availability,
      isFake: account.is_fake,
      disabled: account.availability !== 'both' && account.availability !== selectableAvailability,
    })),
  );

  $effect(() => {
    if (!value) {
      selectedAccount = null;
      return;
    }
    if (selectedAccount?.id === value) return;
    accountApi
      .show(value, tenantSlug)
      .then((account) => (selectedAccount = account))
      .catch(() => (selectedAccount = null));
  });

  async function search(searchTerm: string) {
    const requestId = ++searchRequest;
    loading = true;
    try {
      const term = searchTerm.trim().toLowerCase();
      // Only postable COA accounts can be used as journal lines.
      let result = await accountApi.list(searchTerm.trim(), tenantSlug, true);

      // Keep the combobox useful with older API instances that do not apply
      // the search query consistently: fetch the COA and filter it locally.
      if (term && result.length === 0) {
        const allAccounts = await accountApi.list('', tenantSlug, true);
        result = allAccounts.filter((account) =>
          `${account.code} ${account.name}`.toLowerCase().includes(term),
        );
      }

      if (requestId !== searchRequest) return;
      accounts = result;
    } catch {
      if (requestId === searchRequest) accounts = [];
    } finally {
      loading = false;
    }
  }

  function onSearch(query: string) {
    if (searchTimer) window.clearTimeout(searchTimer);
    if (query) searchTimer = window.setTimeout(() => search(query), 250);
    else search('');
  }

  function pick(id: string) {
    selectedAccount = accounts.find((account) => account.id === id) ?? selectedAccount;
    onSelect(id);
  }
</script>

<Combobox
  {options}
  {value}
  {placeholder}
  {testId}
  {onSearch}
  onSelect={pick}
  selectedLabel={selectedAccount ? `${selectedAccount.code} — ${selectedAccount.name}` : ''}
  emptyText="Akun tidak ditemukan."
  loadingText={loading ? 'Mencari akun…' : null}
  maxResults={Infinity}
/>
