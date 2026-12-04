export type Side = 'left' | 'right';
export type LineEnding = 'LF' | 'CRLF' | 'CR';

export interface SourceFile {
  name: string;
  text: string;
  size: number;
  bom: boolean;
  lineEnding: LineEnding | 'Mixed' | 'None';
  preferredEnding: LineEnding;
  lines: number;
}

export interface OutputSettings {
  lineEnding: LineEnding;
  bom: boolean;
}

export interface DiffLine {
  number: number;
  text: string;
  newline: boolean;
}

export interface DiffRow {
  left?: DiffLine;
  right?: DiffLine;
  block?: number;
}

export interface MergeSegment {
  left: string;
  right: string;
  block?: number;
}

export interface DiffBlock {
  id: number;
  startRow: number;
  endRow: number;
  leftStart: number;
  rightStart: number;
  leftCount: number;
  rightCount: number;
}

export interface Comparison {
  rows: DiffRow[];
  blocks: DiffBlock[];
  segments: MergeSegment[];
}

export interface WorkerRequest {
  kind: 'compare' | 'json';
  left: string;
  right: string;
}

export interface WorkerResult {
  comparison: Comparison;
  formatted?: { left: string; right: string };
}

export type WorkerResponse =
  | { ok: true; result: WorkerResult }
  | { ok: false; error: string };
