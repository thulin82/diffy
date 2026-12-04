import { describe, expect, it } from 'vitest';
import { countLines, decodeSource, encodeOutput, MAX_BYTES, MAX_LINES, mergedFilename, sourceFromText, splitLines, validateFilename } from './files';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('file decoding', () => {
  it('preserves UTF-8 content and metadata while normalizing newlines', () => {
    const source = decodeSource('settings.json', bytes('\ufeffÅ\r\nb\r\n'));
    expect(source).toMatchObject({
      name: 'settings.json', text: 'Å\nb\n', bom: true,
      lineEnding: 'CRLF', preferredEnding: 'CRLF', lines: 2,
    });
  });
  it('recognizes mixed, CR, and absent line endings', () => {
    expect(decodeSource('mixed', bytes('a\r\nb\nc\r')).lineEnding).toBe('Mixed');
    expect(decodeSource('cr', bytes('a\rb\r')).preferredEnding).toBe('CR');
    expect(decodeSource('one', bytes('a')).lineEnding).toBe('None');
    expect(decodeSource('empty', new Uint8Array()).lines).toBe(0);
  });
  it('rejects invalid UTF-8, UTF-16, and binary control characters', () => {
    expect(() => decodeSource('invalid', new Uint8Array([0xc3, 0x28]))).toThrow('not valid UTF-8');
    expect(() => decodeSource('utf16', new Uint8Array([0xff, 0xfe, 0x61, 0]))).toThrow('not valid UTF-8');
    expect(() => decodeSource('binary', bytes('hi\0there'))).toThrow('binary');
  });
  it('accepts exact byte and line limits and rejects above them', () => {
    expect(decodeSource('below', bytes('a'.repeat(MAX_BYTES - 1))).size).toBe(MAX_BYTES - 1);
    expect(decodeSource('exact', bytes('a'.repeat(MAX_BYTES))).size).toBe(MAX_BYTES);
    expect(() => decodeSource('large', new Uint8Array(MAX_BYTES + 1))).toThrow('5 MiB');
    expect(decodeSource('exact', bytes('a\n'.repeat(MAX_LINES))).lines).toBe(MAX_LINES);
    expect(decodeSource('below', bytes('a\n'.repeat(MAX_LINES - 1))).lines).toBe(MAX_LINES - 1);
    expect(() => decodeSource('lines', bytes('a\n'.repeat(MAX_LINES + 1)))).toThrow('50,000');
  });
});

describe('lines and exact output', () => {
  it('creates labeled text sources without stripping content or inferring a BOM', () => {
    const text = '\ufeff  Å\tCase \r\nlast\r';
    const source = sourceFromText('left', text, 'pasted');
    expect(source).toMatchObject({
      name: 'Left pasted text', text: '\ufeff  Å\tCase \nlast\n',
      size: bytes(text).length, bom: false, lineEnding: 'Mixed', lines: 2,
    });
    expect(sourceFromText('right', '', 'edited')).toMatchObject({ name: 'Right edited text', size: 0, lines: 0 });
    expect(mergedFilename(source.name)).toBe('left-pasted.merged.txt');
    expect(mergedFilename('Left edited text')).toBe('left-edited.merged.txt');
  });
  it('bounds actual UTF-8 bytes and lines and rejects malformed Unicode', () => {
    expect(sourceFromText('left', 'Å'.repeat(MAX_BYTES / 2), 'edited').size).toBe(MAX_BYTES);
    expect(() => sourceFromText('left', 'Å'.repeat(MAX_BYTES / 2) + 'a', 'edited')).toThrow('5 MiB');
    expect(sourceFromText('right', 'a\n'.repeat(MAX_LINES), 'pasted').lines).toBe(MAX_LINES);
    expect(() => sourceFromText('right', 'a\n'.repeat(MAX_LINES + 1), 'pasted')).toThrow('50,000');
    for (const text of ['\ud800', '\udc00', 'a\ud800x']) {
      expect(() => sourceFromText('left', text, 'edited')).toThrow('invalid Unicode');
    }
    expect(sourceFromText('left', '😀', 'edited').size).toBe(4);
    expect(() => sourceFromText('left', 'hi\0', 'edited')).toThrow('binary control');
  });
  it.each([
    ['', 0, []],
    ['a', 1, ['a']],
    ['a\n', 1, ['a\n']],
    ['\n', 1, ['\n']],
    ['a\n\n', 2, ['a\n', '\n']],
    ['a\nb', 2, ['a\n', 'b']],
  ] as const)('counts and tokenizes %j', (text, lines, tokens) => {
    expect(countLines(text)).toBe(lines);
    expect(splitLines(text)).toEqual(tokens);
  });
  it.each(['LF', 'CRLF', 'CR'] as const)('encodes %s with and without BOM and final newline', (lineEnding) => {
    const newline = lineEnding === 'CRLF' ? '\r\n' : lineEnding === 'CR' ? '\r' : '\n';
    for (const bom of [false, true]) {
      for (const final of ['', '\n']) {
        expect(encodeOutput(`Å\nb${final}`, { lineEnding, bom }))
          .toEqual(bytes(`${bom ? '\ufeff' : ''}Å${newline}b${final ? newline : ''}`));
      }
    }
    expect(encodeOutput('', { lineEnding, bom: false })).toEqual(new Uint8Array());
  });
  it('validates cross-platform filenames and suggests a separate output', () => {
    for (const name of ['', ' ', '../a', 'a\\b', 'a:b', 'a.', 'a ', 'CON', 'lpt1.txt', 'x'.repeat(201)]) {
      expect(validateFilename(name)).not.toBeNull();
    }
    expect(validateFilename('settings.merged.json')).toBeNull();
    expect(validateFilename('Å notes.txt')).toBeNull();
    expect(mergedFilename('settings.json')).toBe('settings.merged.json');
    expect(mergedFilename('.gitignore')).toBe('.gitignore.merged.txt');
  });
});
