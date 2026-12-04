import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const original = '{\n  "project": "Diffy",\n  "theme": "light",\n  "autosave": false,\n  "tabSize": 2\n}\n';
const modified = '{\n  "project": "Diffy",\n  "theme": "dark",\n  "autosave": false,\n  "tabSize": 4\n}\n';
const input = (page: Page, side: 'left' | 'right') => page.getByLabel(`Choose ${side} file`, { exact: true });

async function load(page: Page, left = original, right = modified) {
  await input(page, 'left').setInputFiles({ name: 'settings.json', mimeType: 'text/plain', buffer: Buffer.from(left) });
  await expect(page.getByText('Left file loaded.', { exact: false })).toBeVisible();
  await input(page, 'right').setInputFiles({ name: 'settings.updated.json', mimeType: 'text/plain', buffer: Buffer.from(right) });
  await expect(page.getByRole('region', { name: 'Original file comparison', exact: true })).toBeVisible();
  await expect(page.getByText('Comparison ready.', { exact: false })).toBeVisible();
}

test.beforeEach(async ({ page }) => { await page.goto('/'); });

test('native pickers, unchanged case, per-block merge, free edit and exact export', async ({ page }) => {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open left file', exact: true }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'settings.json', mimeType: 'text/plain', buffer: Buffer.from(original) });
  await expect(page.getByText('Left file loaded.', { exact: false })).toBeVisible();
  await input(page, 'right').setInputFiles({ name: 'settings.updated.json', mimeType: 'text/plain', buffer: Buffer.from(modified) });
  const comparison = page.getByRole('region', { name: 'Original file comparison', exact: true });
  await expect(comparison.getByRole('status')).toContainText(/1\s*\/\s*2/);
  await expect(comparison.locator('.line-number.removed').first()).toHaveText('Line 3, removed, active difference');
  await expect(comparison.locator('.line-number.added').first()).toHaveText('Line 3, added, active difference');
  await expect(comparison.locator('code').filter({ hasText: '"theme": "light"' })).toHaveText('  "theme": "light",');
  expect(await comparison.locator('code').first().evaluate((element) => getComputedStyle(element).textTransform)).toBe('none');
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original.replace('"light"', '"dark"'));
  await page.getByRole('button', { name: 'Next difference', exact: true }).click();
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(modified);
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  const manual = modified.replace('"autosave": false', '"autosave": true') + '\n';
  await page.getByRole('textbox', { name: 'Merged text', exact: true }).fill(manual);
  await expect(page.getByRole('button', { name: 'Use left', exact: true })).toBeDisabled();
  await expect(page.getByTestId('result-metadata')).toContainText('7 lines');
  await page.getByRole('button', { name: 'Return to guided merge', exact: true }).click();
  await page.getByRole('button', { name: 'Keep current work', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(manual);
  await page.getByRole('button', { name: 'Download merged file', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Output filename', { exact: true }).fill('my-merged.json');
  await dialog.getByLabel('Output line breaks', { exact: true }).selectOption('CRLF');
  await dialog.getByLabel('Include UTF-8 BOM', { exact: true }).check();
  await expect(dialog.getByTestId('result-metadata')).toContainText('UTF-8 BOM');
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('my-merged.json');
  expect(await readFile((await download.path())!)).toEqual(Buffer.from('\ufeff' + manual.replace(/\n/g, '\r\n')));
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(manual);
  await expect(page.getByText('Not yet saved', { exact: true })).toBeVisible();
});

test('drag and drop on both sides; reject multiple files without navigation', async ({ page }) => {
  async function drop(side: 'left' | 'right', values: string[]) {
    const data = await page.evaluateHandle((contents) => {
      const transfer = new DataTransfer();
      contents.forEach((value, i) => transfer.items.add(new File([value], `drop-${i}.txt`, { type: 'text/plain' })));
      return transfer;
    }, values);
    await page.getByRole('region', { name: `${side} file drop zone`, exact: true }).dispatchEvent('drop', { dataTransfer: data });
    await data.dispose();
  }
  await drop('right', [modified]);
  await expect(page.getByText('Right file loaded.', { exact: false })).toBeVisible();
  await drop('left', [original]);
  await expect(page.getByText('Comparison ready.', { exact: false })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
  await drop('left', ['a', 'b']);
  await expect(page.getByRole('alert')).toContainText('exactly one text file');
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
  await expect(page).toHaveURL('/');
});

test('replacement confirmation and failed validation preserve manual work', async ({ page }) => {
  await load(page);
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  await page.getByRole('textbox', { name: 'Merged text', exact: true }).fill('my unsaved result');
  const invalid = { name: 'broken.txt', mimeType: 'text/plain', buffer: Buffer.from([0xc3, 0x28]) };
  await input(page, 'right').setInputFiles(invalid);
  await expect(page.getByRole('dialog')).toContainText('Replace source file?');
  await page.getByRole('button', { name: 'Keep current work', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('my unsaved result');
  await input(page, 'right').setInputFiles(invalid);
  await page.getByRole('button', { name: 'Replace source', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not valid UTF-8');
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('my unsaved result');
  await expect(page.getByRole('region', { name: 'right file drop zone', exact: true })).toContainText('settings.updated.json');
  await page.getByRole('button', { name: 'Reset merge', exact: true }).click();
  await page.getByRole('button', { name: 'Reset merge', exact: true }).last().click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
});

test('JSON preview normalizes temporary copies without changing result or choices', async ({ page }) => {
  const left = '{"z":{"b":2,"a":1},"arr":[3,1],"10":9007199254740993123,"2":-0}';
  const right = '{ "2": -0, "10":9007199254740993123, "arr": [3,1], "z": { "a":1,"b":2 } }';
  await load(page, left, right);
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  await page.getByRole('textbox', { name: 'Merged text', exact: true }).fill('manual text stays');
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Equivalent JSON', { exact: true })).toBeVisible();
  await expect(dialog.locator('code').filter({ hasText: '9007199254740993123' })).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Use right', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('manual text stays');
  await page.getByRole('button', { name: 'Return to guided merge', exact: true }).click();
  await page.getByRole('button', { name: 'Discard manual edits', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(right);
});

test('invalid JSON preview fails visibly while preserving comparison', async ({ page }) => {
  await load(page, '{"x":1,"x":2}', '{}');
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Duplicate JSON key');
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('{"x":1,"x":2}');
});

test('empty files, final newline and mixed-ending metadata are explicit', async ({ page }) => {
  await load(page, '', '');
  await expect(page.getByText('No content differences', { exact: true })).toBeVisible();
  await expect(page.getByTestId('result-metadata')).toContainText('0 lines');
  await input(page, 'right').setInputFiles({ name: 'newline.txt', mimeType: 'text/plain', buffer: Buffer.from('\n') });
  await expect(page.getByText('Addition', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await expect(page.getByTestId('result-metadata')).toContainText('1 line');
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue('\n');
});

test('binary, oversized, unreadable and timed-out inputs keep the last successful comparison', async ({ page }) => {
  await load(page);
  for (const [name, buffer, message] of [
    ['binary.bin', Buffer.from('hi\0there'), 'binary control'],
    ['large.txt', Buffer.alloc(5 * 1024 * 1024 + 1), '5 MiB'],
    ['lines.txt', Buffer.from('a\n'.repeat(50_001)), '50,000'],
  ] as const) {
    await input(page, 'right').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
  }
  await page.evaluate(() => {
    const originalRead = FileReader.prototype.readAsArrayBuffer;
    FileReader.prototype.readAsArrayBuffer = function (file) {
      FileReader.prototype.readAsArrayBuffer = originalRead;
      Object.defineProperty(this, 'error', { value: new DOMException('Access denied', 'NotReadableError') });
      this.dispatchEvent(new ProgressEvent('error'));
      void file;
    };
  });
  await input(page, 'right').setInputFiles({ name: 'unreadable.txt', mimeType: 'text/plain', buffer: Buffer.from('not read') });
  await expect(page.getByRole('alert')).toContainText('Access denied');
  await page.evaluate(() => {
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      postMessage() { /* Simulate a worker which has stopped responding. */ }
    };
  });
  await input(page, 'right').setInputFiles({ name: 'slow.txt', mimeType: 'text/plain', buffer: Buffer.from('slow') });
  await expect(page.getByRole('alert')).toContainText('timed out', { timeout: 8_000 });
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
  await expect(page.getByRole('button', { name: 'Open right file', exact: true })).toBeEnabled();
});

test('large accepted comparisons virtualize and synchronize navigation', async ({ page }) => {
  const lines = Array.from({ length: 50_000 }, (_, i) => `Line ${i + 1}\n`);
  const left = lines.join('');
  lines[49_990] = 'Changed near the end\n';
  await load(page, left, lines.join(''));
  const view = page.getByRole('region', { name: 'Original file comparison', exact: true });
  await expect.poll(() => view.locator('.diff-line').count()).toBeGreaterThan(0);
  expect(await view.locator('.diff-line').count()).toBeLessThan(150);
  await expect(view.getByText('Changed near the end', { exact: true })).toBeVisible();
  const positions = await view.locator('.diff-scroll').evaluateAll((elements) => elements.map((el) => el.scrollTop));
  expect(positions[0]).toBeGreaterThan(200_000);
  expect(Math.abs(positions[0] - positions[1])).toBeLessThan(1);
});

test('comparison and export make no file-content network requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' || !new URL(request.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/)) requests.push(request.url());
  });
  await load(page);
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Temporary formatted comparison', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  await page.getByRole('button', { name: 'Download merged file', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click();
  await downloadPromise;
  expect(requests).toEqual([]);
});

test('canceled picker and export retain comparison, choices and unsaved state', async ({ page }) => {
  await load(page);
  await page.getByRole('button', { name: 'Use right', exact: true }).click();
  const result = original.replace('"light"', '"dark"');
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open right file', exact: true }).click();
  await (await chooserPromise).setFiles([]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(result);
  await page.getByRole('button', { name: 'Download merged file', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Output filename', { exact: true }).fill('CON.txt');
  await dialog.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('reserved by Windows');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(result);
  await expect(page.getByText('Not yet saved', { exact: true })).toBeVisible();
});

test('formatted preview navigation is independent from the original active difference', async ({ page }) => {
  const left = '{"a":1,"b":0,"c":1,"d":0,"e":1}';
  const right = '{"a":2,"b":0,"c":2,"d":0,"e":2}';
  await load(page, left, right);
  const originalView = page.getByRole('region', { name: 'Original file comparison', exact: true });
  await expect(originalView.getByRole('status')).toContainText(/1\s*\/\s*1/);
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('status')).toContainText(/1\s*\/\s*3/);
  await dialog.getByRole('button', { name: 'Next formatted difference', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText(/2\s*\/\s*3/);
  await dialog.getByRole('button', { name: 'Next formatted difference', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText(/3\s*\/\s*3/);
  await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(originalView.getByRole('status')).toContainText(/1\s*\/\s*1/);
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(left);
});

test('metadata updates from source formats and output settings without altering final newline', async ({ page }) => {
  await load(page, '\ufeffa\r\nb\r\n', 'a\nb\n');
  await expect(page.getByRole('region', { name: 'left file drop zone', exact: true })).toContainText('UTF-8 BOM / CRLF / 2 lines');
  await expect(page.getByTestId('result-metadata')).toContainText('UTF-8 BOM');
  await expect(page.getByTestId('result-metadata')).toContainText('CRLF');
  await expect(page.getByText('No content differences', { exact: true })).toBeVisible();
  await page.getByLabel('Output line breaks', { exact: true }).selectOption('LF');
  await page.getByLabel('Include UTF-8 BOM', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Edit result freely', exact: true }).click();
  await page.getByRole('textbox', { name: 'Merged text', exact: true }).fill('one line');
  await expect(page.getByTestId('result-metadata')).toContainText('1 line');
  await expect(page.getByTestId('result-metadata')).toContainText('No final newline');
  await expect(page.getByTestId('result-metadata')).toContainText('No BOM');
});

test('dropping outside a pane or onto a dialog does not navigate away', async ({ page }) => {
  await load(page);
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['replacement'], 'outside.txt', { type: 'text/plain' }));
    return transfer;
  });
  await page.locator('footer').dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByRole('alert')).toContainText('left or right file pane');
  await page.getByRole('button', { name: 'Download merged file', exact: true }).click();
  const canceled = await page.getByRole('dialog').evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['replacement'], 'outside.txt'));
    return !element.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  expect(canceled).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
  await expect(page).toHaveURL('/');
  await data.dispose();
});

test('closing a pending JSON preview cancels work and restores controls', async ({ page }) => {
  await load(page);
  await page.evaluate(() => {
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      postMessage() { /* Keep preview work pending until its cancellation. */ }
    };
  });
  await page.getByRole('button', { name: 'Temporary JSON format (A-Z)', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Formatting temporary');
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open right file', exact: true })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: 'Merged text', exact: true })).toHaveValue(original);
});
