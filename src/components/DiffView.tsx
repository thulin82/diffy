import { useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Comparison, Side } from '../types';

interface Props {
  comparison: Comparison;
  active: number;
  onActive: (index: number) => void;
  choices?: Record<number, Side>;
  onChoose?: (block: number, side: Side) => void;
  disabled?: boolean;
  preview?: boolean;
}

export default function DiffView({ comparison, active, onActive, choices, onChoose, disabled, preview }: Props) {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: comparison.rows.length,
    getScrollElement: () => leftRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });
  const scrollToIndex = virtual.scrollToIndex;
  useEffect(() => {
    const block = comparison.blocks[active];
    if (block) scrollToIndex(block.startRow, { align: 'center' });
    else { if (leftRef.current) leftRef.current.scrollTop = 0; }
  }, [active, comparison, scrollToIndex]);
  const block = comparison.blocks[active];
  const changeType = block ? block.leftCount === 0 ? 'Addition' : block.rightCount === 0 ? 'Deletion' : 'Replacement' : '';
  const prefix = preview ? 'formatted ' : '';

  function syncScroll(side: Side) {
    const current = side === 'left' ? leftRef.current : rightRef.current;
    const other = side === 'left' ? rightRef.current : leftRef.current;
    if (current && other && other.scrollTop !== current.scrollTop) other.scrollTop = current.scrollTop;
  }

  return <section className="diff-view" aria-label={preview ? 'Temporary formatted comparison' : 'Original file comparison'}>
    <div className="diff-toolbar">
      <div className="difference-status" role="status">
        <span className="status-dot" />
        {comparison.blocks.length
          ? <><strong>{active + 1} <span className="muted">/ {comparison.blocks.length}</span></strong> {prefix}differences</>
          : <strong>{preview ? 'Equivalent JSON' : 'No content differences'}</strong>}
      </div>
      <div className="button-group">
        <button className="small-button" disabled={active <= 0 || !block} onClick={() => onActive(active - 1)} aria-label={`Previous ${prefix}difference`}>Previous</button>
        <button className="small-button" disabled={!block || active >= comparison.blocks.length - 1} onClick={() => onActive(active + 1)} aria-label={`Next ${prefix}difference`}>Next</button>
      </div>
    </div>
    {!comparison.blocks.length && <p className="comparison-note">
      {preview ? 'Formatting and key order are normalized in this preview only.' : 'The text matches exactly after line-ending normalization. Check source metadata for encoding and line-break differences.'}
    </p>}
    <div className="pane-labels"><span>LEFT <span className="muted">/ {preview ? 'formatted copy' : 'read-only'}</span></span><span>RIGHT <span className="muted">/ {preview ? 'formatted copy' : 'read-only'}</span></span></div>
    <div className="diff-panes">
      {(['left', 'right'] as const).map((side) => <div
        key={side}
        ref={side === 'left' ? leftRef : rightRef}
        className="diff-scroll"
        tabIndex={0}
        aria-label={`${preview ? 'Formatted ' : ''}${side} file lines`}
        onScroll={() => syncScroll(side)}
      >
        {comparison.rows.length === 0 ? <p className="empty-lines">Empty file / 0 lines</p> : <div
          className="virtual-lines"
          style={{ height: virtual.getTotalSize() }}
        >
          {virtual.getVirtualItems().map((item) => {
            const row = comparison.rows[item.index];
            const line = row[side];
            const changed = row.block !== undefined;
            const selected = changed && row.block === active;
            const status = changed ? side === 'left' ? 'removed' : 'added' : 'unchanged';
            return <div
              key={item.key}
              className={`diff-line ${selected ? 'active-line' : ''} ${!line ? 'missing-line' : ''}`}
              style={{ top: item.start, height: item.size }}
              onClick={() => { if (row.block !== undefined) onActive(row.block); }}
              data-block={row.block}
            >
              <span className="line-gutter">
                {line && <span
                  className={`line-number ${changed ? status : ''}`}
                  title={`Line ${line.number}: ${status}`}
                ><span className="sr-only">Line </span>{line.number}<span className="sr-only">, {status}{selected ? ', active difference' : ''}</span></span>}
              </span>
              <code>{line?.text ?? ''}</code>
              {line && !line.newline && <span className="eof-note" title="This source does not end with a newline">no final newline</span>}
            </div>;
          })}
        </div>}
      </div>)}
    </div>
    {block && <div className="hunk-controls">
      <div>
        <strong>{changeType}</strong>
        <span className="muted"> / left {block.leftCount ? `${block.leftStart}-${block.leftStart + block.leftCount - 1}` : 'no lines'} / right {block.rightCount ? `${block.rightStart}-${block.rightStart + block.rightCount - 1}` : 'no lines'}</span>
      </div>
      {onChoose ? <div className="button-group">
        <button
          className={`small-button ${choices?.[active] !== 'right' ? 'chosen' : ''}`}
          disabled={disabled}
          aria-pressed={choices?.[active] !== 'right'}
          onClick={() => onChoose(active, 'left')}
        >Use left</button>
        <button
          className={`small-button ${choices?.[active] === 'right' ? 'chosen' : ''}`}
          disabled={disabled}
          aria-pressed={choices?.[active] === 'right'}
          onClick={() => onChoose(active, 'right')}
        >Use right</button>
      </div> : <span className="read-only-label">Read-only preview</span>}
    </div>}
    <p className="diff-legend"><span className="legend-removed">Red line numbers: removed</span><span className="legend-added">Green line numbers: added</span><span>Outlined: active difference</span></p>
  </section>;
}
