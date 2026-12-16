<script lang="ts">
  import { Tooltip } from 'bits-ui';
  import { onMount } from 'svelte';

  // App-wide: when text is cut off with an ellipsis (truncate/line-clamp, a select, or an input),
  // hovering it shows the full text in a tooltip. Elements with their own `title` keep theirs.
  const MAX_DEPTH = 4;
  let canvas: HTMLCanvasElement | undefined;
  let tip = $state<{ text: string; anchor: HTMLElement } | null>(null);

  function textWidth(text: string, style: CSSStyleDeclaration): number {
    canvas ??= document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return ctx.measureText(text).width;
  }

  function fullText(el: HTMLElement): string | null {
    const style = getComputedStyle(el);
    if (el instanceof HTMLSelectElement) {
      const text = el.selectedOptions[0]?.text.trim() ?? '';
      // Right padding holds the arrow, so it is not room for text.
      const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return text && textWidth(text, style) > room ? text : null;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      return el.value && el.scrollWidth > el.clientWidth + 1 ? el.value : null;
    }
    const clamped = style.webkitLineClamp !== 'none' && style.webkitLineClamp !== '';
    const cut =
      (style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) ||
      (clamped && el.scrollHeight > el.clientHeight + 1);
    return cut ? el.innerText.replace(/\s+/g, ' ').trim() || null : null;
  }

  function truncatedAncestor(target: EventTarget | null): [HTMLElement, string] | null {
    let el = target instanceof HTMLElement ? target : null;
    for (let depth = 0; el && depth < MAX_DEPTH; depth++, el = el.parentElement) {
      if (el.title) return null;
      const text = fullText(el);
      if (text) return [el, text];
    }
    return null;
  }

  function hide() {
    tip = null;
  }

  function onPointerOver(event: PointerEvent) {
    const found = truncatedAncestor(event.target);
    if (!found) return hide();
    if (found[0] !== tip?.anchor) tip = { anchor: found[0], text: found[1] };
  }

  function onPointerOut(event: PointerEvent) {
    if (tip && !tip.anchor.contains(event.relatedTarget as Node | null)) hide();
  }

  onMount(() => {
    const opts = { passive: true, capture: true } as const;
    document.addEventListener('pointerover', onPointerOver, opts);
    document.addEventListener('pointerout', onPointerOut, opts);
    document.addEventListener('pointerdown', hide, opts);
    document.addEventListener('scroll', hide, opts);
    return () => {
      document.removeEventListener('pointerover', onPointerOver, opts);
      document.removeEventListener('pointerout', onPointerOut, opts);
      document.removeEventListener('pointerdown', hide, opts);
      document.removeEventListener('scroll', hide, opts);
    };
  });
</script>

<Tooltip.Provider disableHoverableContent>
  <Tooltip.Root open={tip !== null} onOpenChange={(open) => !open && hide()}>
    {#if tip}
      <Tooltip.Portal>
        <Tooltip.Content
          customAnchor={tip.anchor}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          class="ak-overflow-tooltip"
          role="tooltip"
          data-testid="overflow-tooltip"
        >
          {tip.text}
        </Tooltip.Content>
      </Tooltip.Portal>
    {/if}
  </Tooltip.Root>
</Tooltip.Provider>

<style>
  :global(.ak-overflow-tooltip) {
    z-index: 1000;
    max-width: min(28rem, calc(100vw - 16px));
    padding: 6px 10px;
    border-radius: 6px;
    background: #111827;
    color: #f9fafb;
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: normal;
    overflow-wrap: anywhere;
    box-shadow: 0 6px 16px rgb(0 0 0 / 0.18);
    pointer-events: none;
  }
</style>
