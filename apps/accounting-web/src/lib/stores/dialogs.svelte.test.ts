import { expect, it } from 'vitest';
import { confirmDialog, dialogs, promptDialog } from './dialogs.svelte.js';

it('resolves confirm and prompt answers and closes the dialog', async () => {
  const accepted = confirmDialog({ title: 'Hapus?' });
  dialogs.settle('');
  expect(await accepted).toBe(true);

  const cancelled = confirmDialog({ title: 'Hapus?' });
  dialogs.settle(null);
  expect(await cancelled).toBe(false);

  const text = promptDialog({ title: 'Kode', label: 'Kode' });
  dialogs.settle('TPL-1');
  expect(await text).toBe('TPL-1');
  expect(dialogs.current).toBeNull();
});

it('cancels the pending dialog when another one opens', async () => {
  const first = confirmDialog({ title: 'Pertama' });
  const second = confirmDialog({ title: 'Kedua' });
  expect(await first).toBe(false);
  expect(dialogs.current?.title).toBe('Kedua');
  dialogs.settle('');
  expect(await second).toBe(true);
});
