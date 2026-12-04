import { describe, expect, it } from 'vitest';
import { checkDeadline, compareText, composeMerge } from './diff';
import type { Side } from './types';

describe('line comparison and deterministic merge', () => {
  it('aligns separated replacements with original line numbers', () => {
    const result = compareText('a\nleft\nsame\nold\nz\n', 'a\nright\nsame\nnew\nz\n');
    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[1]).toMatchObject({ startRow: 3, endRow: 3, leftStart: 4, rightStart: 4, leftCount: 1, rightCount: 1 });
    expect(result.rows[1]).toMatchObject({
      left: { number: 2, text: 'left', newline: true },
      right: { number: 2, text: 'right', newline: true },
    });
    expect(composeMerge(result, {})).toBe('a\nleft\nsame\nold\nz\n');
    expect(composeMerge(result, { 0: 'right' })).toBe('a\nright\nsame\nold\nz\n');
    expect(composeMerge(result, { 1: 'right' })).toBe('a\nleft\nsame\nnew\nz\n');
  });
  it.each([
    ['', ''],
    ['', 'a\nb'],
    ['a\nb', ''],
    ['same\n', 'same\n'],
    ['a', 'a\n'],
    ['\n', ''],
    ['a\nb\n', 'x\na\nb\nz\n'],
    ['a\nb\nc', 'a\nc'],
    ['a\nx\nx\nb', 'a\nx\nb'],
    ['a\n\n', 'a\n'],
  ])('reconstructs both original sources for %j vs %j', (left, right) => {
    const comparison = compareText(left, right);
    const choices: Record<number, Side> = Object.fromEntries(comparison.blocks.map((block) => [block.id, 'right']));
    expect(composeMerge(comparison, {})).toBe(left);
    expect(composeMerge(comparison, choices)).toBe(right);
    expect(comparison.rows.filter((row) => row.left).map((row) => row.left!.number))
      .toEqual(Array.from({ length: comparison.rows.filter((row) => row.left).length }, (_, i) => i + 1));
  });
  it('distinguishes final-newline differences but does not invent an empty-file line', () => {
    expect(compareText('', '').rows).toEqual([]);
    expect(compareText('a', 'a\n').blocks).toHaveLength(1);
    expect(compareText('', '\n').blocks[0]).toMatchObject({ leftCount: 0, rightCount: 1 });
  });
  it('reconstructs randomized repeated-line inputs', () => {
    let seed = 41;
    const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
    for (let i = 0; i < 200; i++) {
      const source = () => Array.from({ length: next() % 35 }, () => `${next() % 7}\n`).join('') + (next() % 2 ? 'tail' : '');
      const left = source();
      const right = source();
      const comparison = compareText(left, right);
      expect(composeMerge(comparison, {})).toBe(left);
      expect(composeMerge(comparison, Object.fromEntries(comparison.blocks.map((block) => [block.id, 'right'])))).toBe(right);
    }
  });
  it('fails explicitly when the computation deadline expires', () => {
    expect(() => checkDeadline(performance.now() - 1)).toThrow('budget');
    expect(() => compareText('a', 'b', performance.now() - 1)).toThrow('budget');
  });
});
