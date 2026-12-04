import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { Side, SourceFile } from '../types';

interface Props {
  side: Side;
  source?: SourceFile;
  disabled: boolean;
  showPreview: boolean;
  onFile: (file: File) => void;
  onError: (message: string) => void;
  onEdit: () => void;
  onPaste: () => void;
}

export function sourceMetadata(source: SourceFile): string {
  return `UTF-8${source.bom ? ' BOM' : ''} / ${source.lineEnding === 'None' ? 'No line breaks' : source.lineEnding} / ${source.lines.toLocaleString()} ${source.lines === 1 ? 'line' : 'lines'}`;
}

export default function FileCard({ side, source, disabled, showPreview, onFile, onError, onEdit, onPaste }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const counter = useRef(0);
  function drop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    counter.current = 0;
    setDragging(false);
    if (disabled) { onError('Please wait for the current operation to finish before loading another file.'); return; }
    const files = event.dataTransfer.files;
    const directory = [...event.dataTransfer.items].some((item) => item.webkitGetAsEntry?.()?.isDirectory);
    if (directory || files.length !== 1) {
      onError('Drop exactly one text file into each pane. Folders and multiple files are not supported.');
      return;
    }
    onFile(files[0]);
  }
  return (
    <section
      className={`file-card ${source ? 'has-file' : ''} ${dragging ? 'dragging' : ''}`}
      aria-label={`${side} file drop zone`}
      onDragEnter={(event) => {
        event.preventDefault();
        if (event.dataTransfer.types.includes('Files')) { counter.current++; setDragging(true); }
      }}
      onDragLeave={() => { if (--counter.current <= 0) { counter.current = 0; setDragging(false); } }}
      onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'; }}
      onDrop={drop}
    >
      <div className="file-topline">
        <span className="eyebrow">{side} <span className="muted">/ {side === 'left' ? 'original' : 'modified'}</span></span>
        <button className="small-button" disabled={disabled} onClick={() => input.current?.click()}>
          Open {side} file
        </button>
      </div>
      <div className="source-actions">
        <button className="small-button" disabled={disabled} onClick={onEdit} aria-label={`Edit ${side} text`}>Edit text</button>
        <button className="small-button" disabled={disabled} onClick={onPaste}>Paste text into {side.toUpperCase()}</button>
      </div>
      <input
        ref={input}
        type="file"
        className="file-input"
        aria-label={`Choose ${side} file`}
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onFile(file);
        }}
      />
      {source ? <>
        <h2 className="filename" title={source.name}>{source.name}</h2>
        <p className="file-meta">{sourceMetadata(source)} <span className="file-size">/ {source.size.toLocaleString()} bytes</span></p>
        {showPreview && <div className="single-preview">
          <pre>{source.text.split('\n').slice(0, 8).join('\n') || '(empty file)'}</pre>
          <p>First 8 lines. Open the other file to compare all content.</p>
        </div>}
      </> : <button className="empty-file" disabled={disabled} onClick={() => input.current?.click()} aria-label={`Browse or drop ${side} text file`}>
        <span className="file-symbol" aria-hidden="true">{side === 'left' ? '[ - ]' : '[ + ]'}</span>
        <strong>Drop a text file here</strong>
        <span>or browse your computer</span>
        <small>UTF-8 / up to 5 MiB and 50,000 lines</small>
      </button>}
      {dragging && <div className="drop-overlay" aria-hidden="true">Drop to load {side} file</div>}
    </section>
  );
}
