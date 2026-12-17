<script lang="ts">
  import { ArrowRight, Sparkles } from '@lucide/svelte';
  import type { JournalTemplateSummary } from '$lib/api/template.js';

  interface Props {
    templates: JournalTemplateSummary[];
    onPick?: (t: JournalTemplateSummary) => void;
  }
  let { templates, onPick }: Props = $props();
</script>

<section
  class="rounded-lg border border-border-default bg-card-bg p-4 shadow-xs"
  data-testid="template-sidebar"
>
  <header class="mb-3 flex items-start justify-between">
    <div>
      <strong class="block text-sm font-bold leading-tight text-text-default">
        <Sparkles class="mr-1 inline h-3.5 w-3.5 align-[-2px] text-primary" aria-hidden="true" /> Mulai
        dari template
      </strong>
      <span class="block text-xs text-text-muted leading-snug mt-1"
        >Pilih bookmarked journal template</span
      >
    </div>
  </header>

  <div class="grid gap-2">
    {#if templates.length > 0}
      {#each templates as template (template.id)}
        <button
          type="button"
          class="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border-soft bg-card-bg p-2.5 text-left transition-colors hover:border-primary hover:bg-page-bg"
          onclick={() => onPick?.(template)}
          data-testid={`journal-template-${template.code}`}
        >
          <span
            class="flex h-8 w-8 items-center justify-center rounded-md bg-primary-light text-primary font-bold"
          >
            T
          </span>
          <span class="min-w-0">
            <strong class="block truncate text-sm font-bold text-text-default"
              >{template.name}</strong
            >
            <span class="flex items-center gap-2 truncate text-xs text-text-muted">
              <span
                class="rounded-full px-1.5 py-0.5 text-[10px] font-semibold {template.journal_mode ===
                'fiscal'
                  ? 'bg-[#facc15] text-[#5a4300]'
                  : template.journal_mode === 'both'
                    ? 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white'
                    : 'bg-[#22c55e] text-white'}"
                >{template.journal_mode === 'fiscal'
                  ? 'Fiskal'
                  : template.journal_mode === 'both'
                    ? 'Intern & Fiskal'
                    : 'Intern'}</span
              >
              <span class="truncate">{template.description ?? `${template.lines_count} baris`}</span
              >
            </span>
          </span>
          <ArrowRight class="h-3.5 w-3.5 shrink-0 text-text-muted/60" aria-hidden="true" />
        </button>
      {/each}
    {:else}
      <div class="rounded-md border border-dashed border-border-soft px-3 py-4 text-center">
        <p class="text-xs text-text-muted">Belum ada template untuk mode ini.</p>
        <a
          class="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary-active"
          href="/template-jurnal"
          >Buat template <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" /></a
        >
      </div>
    {/if}
  </div>

  <a
    class="mt-3 flex items-center justify-center gap-1 text-xs font-semibold text-text-muted hover:text-primary"
    href="/template-jurnal"
  >
    Lihat semua template <ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
  </a>
</section>
