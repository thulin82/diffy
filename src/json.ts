import { parseTree, printParseErrorCode } from 'jsonc-parser';
import type { Node, ParseError } from 'jsonc-parser';
import { checkDeadline, COMPUTE_BUDGET_MS } from './diff';
import { countLines, MAX_BYTES, MAX_LINES } from './files';

export const MAX_JSON_DEPTH = 128;

export function formatJson(text: string, deadline = performance.now() + COMPUTE_BUDGET_MS): string {
  checkDeadline(deadline);
  if (new TextEncoder().encode(text).length > MAX_BYTES || countLines(text) > MAX_LINES) {
    throw new Error('JSON input exceeds 5 MiB or 50,000 lines.');
  }
  // Check depth before parsing so deeply nested input cannot overflow the parser stack.
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if ((i & 4095) === 0) checkDeadline(deadline);
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') {
      if (++depth > MAX_JSON_DEPTH) throw new Error(`JSON exceeds the safe nesting limit of ${MAX_JSON_DEPTH} levels.`);
    } else if (char === '}' || char === ']') depth--;
  }
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: false, disallowComments: true, allowEmptyContent: false });
  if (!root || errors.length) {
    const first = errors[0];
    throw new Error(first
      ? `Invalid JSON at character ${first.offset + 1}: ${printParseErrorCode(first.error)}. Compare the original text instead.`
      : 'This file does not contain a JSON value.');
  }
  const chunks: string[] = [];
  let length = 0;
  let lines = 1;
  function write(value: string) {
    checkDeadline(deadline);
    length += value.length;
    lines += value.split('\n').length - 1;
    if (length > MAX_BYTES || lines > MAX_LINES) {
      throw new Error('Formatted JSON would exceed 5 MiB or 50,000 lines. Compare the original text instead.');
    }
    chunks.push(value);
  }
  function visit(node: Node, level: number) {
    checkDeadline(deadline);
    if (node.type !== 'object' && node.type !== 'array') {
      // Raw source slices preserve large numbers, -0, exponents, and string escapes exactly.
      write(text.slice(node.offset, node.offset + node.length));
      return;
    }
    const object = node.type === 'object';
    const children = [...(node.children ?? [])];
    if (object) {
      const keys = new Set<string>();
      for (const property of children) {
        const key: unknown = property.children?.[0]?.value;
        if (typeof key !== 'string') throw new Error('Cannot safely read a JSON object key.');
        if (keys.has(key)) throw new Error(`Duplicate JSON key ${JSON.stringify(key)}. Preview refused to avoid losing data.`);
        keys.add(key);
      }
      children.sort((a, b) => {
        const left: string = a.children![0].value;
        const right: string = b.children![0].value;
        return left < right ? -1 : left > right ? 1 : 0;
      });
    }
    write(object ? '{' : '[');
    children.forEach((child, index) => {
      write(`\n${'  '.repeat(level + 1)}`);
      if (object) {
        const [key, value] = child.children!;
        write(text.slice(key.offset, key.offset + key.length));
        write(': ');
        visit(value, level + 1);
      } else visit(child, level + 1);
      if (index !== children.length - 1) write(',');
    });
    if (children.length) write(`\n${'  '.repeat(level)}`);
    write(object ? '}' : ']');
  }
  visit(root, 0);
  const result = chunks.join('');
  if (new TextEncoder().encode(result).length > MAX_BYTES) {
    throw new Error('Formatted JSON would exceed 5 MiB. Compare the original text instead.');
  }
  checkDeadline(deadline);
  return result;
}
