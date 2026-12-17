<script lang="ts">
  import { untrack } from 'svelte';
  import type { TableHandlerInterface } from '@vincjo/datatables';

  type Searchable = TableHandlerInterface<any> & {
    createSearch(scope?: string[]): ReturnType<TableHandlerInterface<any>['createSearch']>;
  };

  let {
    table,
    value = $bindable(''),
    scope,
    placeholder = 'Cari di tabel…',
    class: className = '',
    testid,
  }: {
    /** Several tables filter together, e.g. the sections of one report. */
    table: TableHandlerInterface<any> | TableHandlerInterface<any>[];
    value?: string;
    scope?: string[];
    placeholder?: string;
    class?: string;
    testid?: string;
  } = $props();

  const searches = untrack(() =>
    (Array.isArray(table) ? table : [table]).map((t) => (t as Searchable).createSearch(scope)),
  );

  // Follows the bound value, so a page can restore a saved query after mount.
  $effect(() => {
    const next = value;
    untrack(() => {
      for (const search of searches) if (search.value !== next) search.init(next);
    });
  });
</script>

<input
  type="search"
  class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm text-text-default placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-64 {className}"
  {placeholder}
  aria-label={placeholder}
  {value}
  oninput={(event) => (value = event.currentTarget.value)}
  data-testid={testid}
/>
