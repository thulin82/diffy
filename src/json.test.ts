import { describe, expect, it } from 'vitest';
import { formatJson, MAX_JSON_DEPTH } from './json';
import { MAX_BYTES, MAX_LINES } from './files';

describe('temporary lossless JSON formatting', () => {
  it('sorts keys recursively without changing arrays, case, or numeric precision', () => {
    const result = formatJson('{"z":[{"b":2,"a":1},3,1],"theme":"light","n":9007199254740993123,"2":-0,"10":1e999,"a":{"z":null,"A":true}}');
    expect(result).toBe('{\n  "10": 1e999,\n  "2": -0,\n  "a": {\n    "A": true,\n    "z": null\n  },\n  "n": 9007199254740993123,\n  "theme": "light",\n  "z": [\n    {\n      "a": 1,\n      "b": 2\n    },\n    3,\n    1\n  ]\n}');
  });
  it('normalizes indentation and key order, not original strings', () => {
    const original = '{ "z": 2,\n"a": 1 }';
    expect(formatJson(original)).toBe(formatJson('{"a":1,"z":2}'));
    expect(original).toBe('{ "z": 2,\n"a": 1 }');
    expect(formatJson('{"x":"\\u0041","__proto__":{"b":1,"a":2}}')).toContain('"x": "\\u0041"');
  });
  it.each(['', '{"a":1,}', '{"a":}', '[1,]', '// comment\n{}', '{} {}', '{"a":01}', '{"a":NaN}'])('rejects invalid JSON %j', (text) => {
    expect(() => formatJson(text)).toThrow();
  });
  it('rejects duplicate keys at every depth, including escape-equivalent keys', () => {
    expect(() => formatJson('{"a":1,"a":2}')).toThrow('Duplicate');
    expect(() => formatJson('{"n":{"a":1,"\\u0061":2}}')).toThrow('Duplicate');
  });
  it('handles primitive roots, empty objects and arrays', () => {
    for (const value of ['null', 'true', 'false', '"hello"', '123456789012345678901', '{}', '[]']) {
      expect(formatJson(` ${value} `)).toBe(value);
    }
  });
  it('bounds input depth, expanded lines, expanded bytes and computation', () => {
    expect(() => formatJson('['.repeat(MAX_JSON_DEPTH + 1) + '0' + ']'.repeat(MAX_JSON_DEPTH + 1))).toThrow('nesting');
    expect(() => formatJson('[' + '0,'.repeat(MAX_LINES) + '0]')).toThrow('50,000');
    expect(() => formatJson('"'+ 'a'.repeat(MAX_BYTES) + '"')).toThrow('input exceeds');
    expect(() => formatJson('{}', performance.now() - 1)).toThrow('budget');
    const payload = JSON.stringify(Array.from({ length: 10_000 }, () => 'x'.repeat(520)));
    expect(payload.length).toBeLessThan(MAX_BYTES);
    expect(() => formatJson(payload)).toThrow('5 MiB');
  });
});
