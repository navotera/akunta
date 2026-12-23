/**
 * Promise-based replacements for window.confirm / prompt / alert.
 * Rendered once by AppDialog.svelte in the root layout.
 */
interface DialogRequest {
  kind: 'confirm' | 'prompt' | 'alert';
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  label?: string;
  value?: string;
  resolve: (answer: string | null) => void;
}

type ConfirmOptions = Pick<DialogRequest, 'title' | 'message' | 'confirmLabel' | 'danger'>;
type PromptOptions = Pick<DialogRequest, 'title' | 'message' | 'confirmLabel' | 'value'> & {
  label: string;
};

let current = $state.raw<DialogRequest | null>(null);

function ask(request: Omit<DialogRequest, 'resolve'>): Promise<string | null> {
  dialogs.settle(null);
  return new Promise((resolve) => {
    current = { ...request, resolve };
  });
}

export const dialogs = {
  get current(): DialogRequest | null {
    return current;
  },
  /** Close the open dialog; null means cancelled. */
  settle(answer: string | null): void {
    const request = current;
    current = null;
    request?.resolve(answer);
  },
};

export async function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return (await ask({ kind: 'confirm', ...options })) !== null;
}

/** Resolves to the entered text, or null when cancelled. */
export function promptDialog(options: PromptOptions): Promise<string | null> {
  return ask({ kind: 'prompt', ...options });
}

export async function alertDialog(message: string, title = 'Terjadi kesalahan'): Promise<void> {
  await ask({ kind: 'alert', title, message, confirmLabel: 'Tutup' });
}
