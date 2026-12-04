import { diffArrays } from 'diff';
import { splitLines } from './files';
import type { Comparison, DiffLine, Side } from './types';

export const COMPUTE_BUDGET_MS = 2_000;

export function checkDeadline(deadline: number): void {
  if (performance.now() >= deadline) {
    throw new Error('Comparison exceeded the two-second computation budget. Try smaller or less dissimilar files. Your previous comparison is unchanged.');
  }
}

export function compareText(left: string, right: string, deadline = performance.now() + COMPUTE_BUDGET_MS): Comparison {
  checkDeadline(deadline);
  const changes = diffArrays(splitLines(left), splitLines(right), {
    timeout: Math.max(1, deadline - performance.now()),
  });
  if (!changes) throw new Error('These files are too different to compare within two seconds. Try smaller files. Your previous comparison is unchanged.');
  const result: Comparison = { rows: [], blocks: [], segments: [] };
  let leftNumber = 1;
  let rightNumber = 1;
  const line = (token: string, number: number): DiffLine => ({
    number, text: token.endsWith('\n') ? token.slice(0, -1) : token, newline: token.endsWith('\n'),
  });
  for (let index = 0; index < changes.length; index++) {
    checkDeadline(deadline);
    const change = changes[index];
    if (!change.added && !change.removed) {
      const text = change.value.join('');
      result.segments.push({ left: text, right: text });
      for (const token of change.value) {
        result.rows.push({ left: line(token, leftNumber++), right: line(token, rightNumber++) });
      }
      continue;
    }
    const leftTokens: string[] = [];
    const rightTokens: string[] = [];
    while (index < changes.length && (changes[index].added || changes[index].removed)) {
      const part = changes[index];
      const target = part.removed ? leftTokens : rightTokens;
      for (const token of part.value) target.push(token);
      index++;
    }
    index--;
    const block = result.blocks.length;
    const startRow = result.rows.length;
    const leftStart = leftNumber;
    const rightStart = rightNumber;
    for (let row = 0; row < Math.max(leftTokens.length, rightTokens.length); row++) {
      result.rows.push({
        block,
        left: row < leftTokens.length ? line(leftTokens[row], leftNumber++) : undefined,
        right: row < rightTokens.length ? line(rightTokens[row], rightNumber++) : undefined,
      });
    }
    result.blocks.push({
      id: block, startRow, endRow: result.rows.length - 1, leftStart, rightStart,
      leftCount: leftTokens.length, rightCount: rightTokens.length,
    });
    result.segments.push({ block, left: leftTokens.join(''), right: rightTokens.join('') });
  }
  checkDeadline(deadline);
  return result;
}

export function composeMerge(comparison: Comparison, choices: Record<number, Side>): string {
  return comparison.segments.map((segment) => segment.block === undefined
    ? segment.left
    : segment[choices[segment.block] ?? 'left']).join('');
}
