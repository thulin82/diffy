import type { LineEnding, OutputSettings, SourceFile } from './types';

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_LINES = 50_000;
export const LIMIT_MESSAGE = 'Files must be at most 5 MiB and 50,000 lines. Split or reduce this file and try again.';

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n|\r/g, '\n');
}

export function countLines(text: string): number {
  if (!text) return 0;
  const matches = text.match(/\n/g);
  return (matches?.length ?? 0) + (text.endsWith('\n') ? 0 : 1);
}

export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

export function decodeSource(name: string, bytes: Uint8Array): SourceFile {
  if (bytes.byteLength > MAX_BYTES) throw new Error(LIMIT_MESSAGE);
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? bytes.subarray(3) : bytes);
  } catch {
    throw new Error('This file is not valid UTF-8. Convert it to UTF-8 text and try again.');
  }
  return describeSource(name, decoded, bytes.byteLength, bom);
}

export function sourceFromText(side: 'left' | 'right', text: string, origin: 'edited' | 'pasted'): SourceFile {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error('Text contains invalid Unicode. Remove incomplete surrogate characters and try again.');
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new Error('Text contains invalid Unicode. Remove incomplete surrogate characters and try again.');
    }
  }
  const size = new TextEncoder().encode(text).byteLength;
  if (size > MAX_BYTES) throw new Error(LIMIT_MESSAGE);
  return describeSource(`${side === 'left' ? 'Left' : 'Right'} ${origin} text`, text, size, false);
}

function describeSource(name: string, decoded: string, size: number, bom: boolean): SourceFile {
  // Control characters are explicitly rejected as binary input.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(decoded)) {
    throw new Error('This file contains binary control characters. Select a UTF-8 text file instead.');
  }
  const endings: Record<LineEnding, number> = { LF: 0, CRLF: 0, CR: 0 };
  for (const match of decoded.matchAll(/\r\n|\r|\n/g)) {
    endings[match[0] === '\r\n' ? 'CRLF' : match[0] === '\r' ? 'CR' : 'LF']++;
  }
  const used = (Object.keys(endings) as LineEnding[]).filter((key) => endings[key] > 0);
  const preferredEnding = used.reduce<LineEnding>(
    (best, key) => endings[key] > endings[best] ? key : best,
    'LF',
  );
  const text = normalizeNewlines(decoded);
  const lines = countLines(text);
  if (lines > MAX_LINES) throw new Error(LIMIT_MESSAGE);
  return {
    name, text, lines, bom, size, preferredEnding,
    lineEnding: used.length > 1 ? 'Mixed' : used[0] ?? 'None',
  };
}

export async function readSource(file: File): Promise<SourceFile> {
  if (file.size > MAX_BYTES) throw new Error(LIMIT_MESSAGE);
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    const timer = window.setTimeout(() => {
      reader.abort();
      reject(new Error('Reading this file took too long. Check that the file is available locally and retry.'));
    }, 10_000);
    reader.onload = () => {
      window.clearTimeout(timer);
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error('The browser could not read this file as bytes.'));
    };
    reader.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error(`Cannot read this file: ${reader.error?.message ?? 'check its permissions and availability'}.`));
    };
    reader.onabort = () => {
      window.clearTimeout(timer);
      reject(new Error('File reading was interrupted. Check that the file is available locally and retry.'));
    };
    reader.readAsArrayBuffer(file);
  });
  return decodeSource(file.name, new Uint8Array(bytes));
}

export function validateFilename(name: string): string | null {
  if (!name.trim() || name !== name.trim()) return 'Enter a filename without leading or trailing spaces.';
  // Windows filenames cannot contain control characters.
  // eslint-disable-next-line no-control-regex
  if (name.length > 200 || /[<>:"/\\|?*\u0000-\u001f]/.test(name) || /[. ]$/.test(name)) {
    return 'Use a filename of at most 200 characters without path separators or reserved characters.';
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    return 'This filename is reserved by Windows. Choose another name.';
  }
  return null;
}

export function mergedFilename(name: string): string {
  if (/^(Left|Right) (edited|pasted) text$/.test(name)) {
    return `${name.toLowerCase().replace(/ text$/, '').replace(/ /g, '-')}.merged.txt`;
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}.merged${name.slice(dot)}` : `${name}.merged.txt`;
}

export function encodeOutput(text: string, settings: OutputSettings): Uint8Array<ArrayBuffer> {
  const ending = settings.lineEnding === 'CRLF' ? '\r\n' : settings.lineEnding === 'CR' ? '\r' : '\n';
  const normalized = normalizeNewlines(text);
  const output = settings.lineEnding === 'LF' ? normalized : normalized.replace(/\n/g, ending);
  return new TextEncoder().encode((settings.bom ? '\ufeff' : '') + output);
}

export function downloadResult(text: string, name: string, settings: OutputSettings): void {
  const error = validateFilename(name);
  if (error) throw new Error(error);
  const blob = new Blob([encodeOutput(text, settings)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
