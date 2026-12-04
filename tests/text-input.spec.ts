import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const pane = (page: Page, side: 'left' | 'right') => page.getByRole('region', { name: `${side} file drop zone`, exact: true });

async function clipboard(page: Page, text: string, failure = '') {
  await page.evaluate(({ text, failure }) => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: () => failure ? Promise.reject(new DOMException(failure, 'NotAllowedError')) : Promise.resolve(text) },
    });
  }, { text, failure });
}

async function edit(page: Page, side: 'left' | 'right', text: string) {
  await pane(page, side).getByRole('button', { name: `Edit ${side} text`, exact: true }).click();
  await page.getByRole('textbox', { name: `${side.toUpperCase()} source text`, exact: true }).fill(text);
  await page.getByRole('button', { name: `Apply text to ${side.toUpperCase()}`, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('real browser clipboard reads work directly for both panels', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const clipboardText = await page.evaluate(async () => {
    await navigator.clipboard.writeText('  Å\tCase \n');
    return navigator.clipboard.readText();
  });
  await pane(page, 'left').getByRole('button', { name: 'Paste text into LEFT' }).click();
  await expect(pane(page, 'left')).toContainText('Left pasted text');
  await page.evaluate(() => navigator.clipboard.writeText('other\n'));
  await pane(page, 'right').getByRole('button', { name: 'Paste text into RIGHT' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('  Å\tCase \n');
  await expect(pane(page, 'left')).toContainText(`${Buffer.byteLength(clipboardText)} bytes`);
  await expect(pane(page, 'right')).toContainText('Right pasted text');
});

test('edit and direct paste on both sides, seeded drafts, preview and exact download', async ({ page }) => {
  const outbound: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' || !['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname)) outbound.push(request.url());
  });
  const left = '{\n  "Theme": "light",\n  "tabs": 2\n}\n';
  const right = '{\n  "Theme": "dark",\n  "tabs": 2\n}\n';
  await edit(page, 'left', left);
  await expect(pane(page, 'left')).toContainText('Left edited text');
  await clipboard(page, right);
  await pane(page, 'right').getByRole('button', { name: 'Paste text into RIGHT', exact: true }).click();
  await expect(page.getByText('Comparison ready.', { exact: false })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(pane(page, 'right')).toContainText('Right pasted text');
  await pane(page, 'left').getByRole('button', { name: 'Edit left text' }).click();
  await expect(page.getByRole('textbox', { name: 'LEFT source text', exact: true })).toHaveValue(left);
  await page.getByRole('textbox', { name: 'LEFT source text', exact: true }).fill('discard this');
  await page.keyboard.press('Escape');
  await expect(pane(page, 'left').getByRole('button', { name: 'Edit left text' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(left);
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Temporary formatted comparison', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await page.getByRole('button', { name: 'Download merged file', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('left-edited.merged.txt');
  expect(await readFile((await download.path())!)).toEqual(Buffer.from(right));
  expect(outbound).toEqual([]);
});

test('direct paste failures and replacement confirmation preserve manual work and use one snapshot', async ({ page }) => {
  await clipboard(page, 'left\n');
  await pane(page, 'left').getByRole('button', { name: 'Paste text into LEFT' }).click();
  await expect(pane(page, 'left')).toContainText('Left pasted text');
  await edit(page, 'right', 'right\n');
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  const merged = page.getByRole('textbox', { name: 'Merged text', exact: true });
  await merged.fill('unsaved work');
  for (const [text, failure, message] of [
    ['', 'Permission denied', 'Permission denied'],
    ['', '', 'No clipboard text'],
    ['bad\0text', '', 'binary control'],
    ['x'.repeat(5 * 1024 * 1024 + 1), '', '5 MiB'],
  ]) {
    await clipboard(page, text, failure);
    await pane(page, 'right').getByRole('button', { name: 'Paste text into RIGHT' }).click();
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(merged).toHaveValue('unsaved work');
  }
  await clipboard(page, 'snapshot');
  await pane(page, 'right').getByRole('button', { name: 'Paste text into RIGHT' }).click();
  await expect(page.getByRole('dialog')).toContainText('Replace RIGHT with clipboard text?');
  await page.getByRole('button', { name: 'Keep current work', exact: true }).click();
  await expect(merged).toHaveValue('unsaved work');
  await pane(page, 'right').getByRole('button', { name: 'Paste text into RIGHT' }).click();
  await clipboard(page, 'must not be read');
  await page.getByRole('button', { name: 'Replace source', exact: true }).click();
  await expect(page.getByText('Comparison ready.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await expect(merged).toHaveValue('snapshot');
});

test('editor validation, declined confirmation and worker failure retain the draft and old work', async ({ page }) => {
  await edit(page, 'left', 'left');
  await edit(page, 'right', 'right');
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  await page.getByRole('textbox', { name: 'Merged text', exact: true }).fill('manual');
  await pane(page, 'right').getByRole('button', { name: 'Edit right text' }).click();
  const draft = page.getByRole('textbox', { name: 'RIGHT source text', exact: true });
  await draft.evaluate((element) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(element, 'a\n'.repeat(50_001));
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Apply text to RIGHT' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('50,000');
  await draft.fill('new right');
  await page.getByRole('button', { name: 'Apply text to RIGHT' }).click();
  await page.getByRole('button', { name: 'Keep current work' }).click();
  await expect(draft).toHaveValue('new right');
  await page.evaluate(() => {
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      postMessage() { /* Simulate an unresponsive worker. */ }
    };
  });
  await page.getByRole('button', { name: 'Apply text to RIGHT' }).click();
  await page.getByRole('button', { name: 'Replace source', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('timed out', { timeout: 8_000 });
  await expect(draft).toHaveValue('new right');
  await page.getByRole('button', { name: 'Apply text to RIGHT' }).click();
  await page.getByRole('button', { name: 'Replace source', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(pane(page, 'right').getByRole('button', { name: 'Edit right text' })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('manual');
});

test('clipboard unavailable, timeout and late read do not load a source or open an editor', async ({ page }) => {
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); });
  await pane(page, 'left').getByRole('button', { name: 'Paste text into LEFT' }).click();
  await expect(page.getByRole('alert')).toContainText('unavailable');
  await page.clock.install();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: () => new Promise<string>((resolve) => setTimeout(() => resolve('late'), 15_000)) },
    });
  });
  await pane(page, 'left').getByRole('button', { name: 'Paste text into LEFT' }).click();
  await expect(pane(page, 'right').getByRole('button', { name: 'Edit right text' })).toBeDisabled();
  await page.clock.fastForward(10_001);
  await expect(page.getByRole('alert')).toContainText('timed out');
  await edit(page, 'left', 'new source');
  await page.clock.fastForward(5_000);
  await expect(pane(page, 'left')).toContainText('new source');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('file and edited input can be mixed in either order; intentional empty text is valid', async ({ page }) => {
  await page.getByLabel('Choose right file', { exact: true }).setInputFiles({ name: 'right.txt', mimeType: 'text/plain', buffer: Buffer.from('file') });
  await expect(pane(page, 'right')).toContainText('right.txt');
  await edit(page, 'left', '');
  await expect(page.getByTestId('result-metadata')).toContainText('0 lines');
  await pane(page, 'left').getByRole('button', { name: 'Edit left text' }).click();
  const draft = page.getByRole('textbox', { name: 'LEFT source text', exact: true });
  await draft.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(new File(['image'], 'image.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('plain text');
  await page.keyboard.press('Escape');
  await page.getByLabel('Choose left file', { exact: true }).setInputFiles({ name: 'left.txt', mimeType: 'text/plain', buffer: Buffer.from('file') });
  await expect(page.getByText('Comparison ready.', { exact: false })).toBeVisible();
  await edit(page, 'right', '  Å\tCase \n');
  await expect(pane(page, 'left')).toContainText('left.txt');
  await expect(pane(page, 'right')).toContainText('Right edited text');
});
