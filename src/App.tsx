import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Dialog from './components/Dialog';
import DiffView from './components/DiffView';
import FileCard from './components/FileCard';
import { composeMerge } from './diff';
import { countLines, downloadResult, errorMessage, mergedFilename, normalizeNewlines, readSource, sourceFromText, validateFilename } from './files';
import { readClipboardText } from './clipboard';
import type { Comparison, LineEnding, OutputSettings, Side, SourceFile, WorkerResult } from './types';
import { runComparison } from './worker';

interface ConfirmAction { title: string; message: string; label: string; action: () => void }

const initialSettings: OutputSettings = { lineEnding: 'LF', bom: false };

function ResultMetadata({ text, settings }: { text: string; settings: OutputSettings }) {
  const lines = countLines(text);
  return <p className="result-meta" data-testid="result-metadata">
    <span>UTF-8{settings.bom ? ' BOM' : ' / No BOM'}</span>
    <span>{settings.lineEnding}</span>
    <span>{lines.toLocaleString()} {lines === 1 ? 'line' : 'lines'}</span>
    <span>{text.endsWith('\n') ? 'Final newline' : 'No final newline'}</span>
  </p>;
}

export default function App() {
  const [sources, setSources] = useState<Partial<Record<Side, SourceFile>>>({});
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [choices, setChoices] = useState<Record<number, Side>>({});
  const [active, setActive] = useState(0);
  const [manual, setManual] = useState<string | null>(null);
  const [settings, setSettings] = useState<OutputSettings>(initialSettings);
  const [filename, setFilename] = useState('merged.txt');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<WorkerResult | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewActive, setPreviewActive] = useState(0);
  const [textDraft, setTextDraft] = useState<{ side: Side; text: string } | null>(null);
  const [textError, setTextError] = useState('');
  const lock = useRef(false);
  const task = useRef<AbortController | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const guided = useMemo(() => comparison ? composeMerge(comparison, choices) : '', [comparison, choices]);
  const result = manual ?? guided;
  const dirty = Boolean(comparison && sources.left && (
    result !== sources.left.text
    || settings.bom !== sources.left.bom
    || settings.lineEnding !== sources.left.preferredEnding
  ));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => () => { task.current?.abort(); }, []);
  useEffect(() => {
    const preventNavigation = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      if (event.type === 'drop' && !event.defaultPrevented) {
        setError('Drop the file into the left or right file pane. Close any dialog first to load another file.');
        setNotice('');
      }
      event.preventDefault();
    };
    document.addEventListener('dragover', preventNavigation);
    document.addEventListener('drop', preventNavigation);
    return () => {
      document.removeEventListener('dragover', preventNavigation);
      document.removeEventListener('drop', preventNavigation);
    };
  }, []);
  useEffect(() => { if (manual !== null) editor.current?.focus(); }, [manual !== null]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  function report(message: string) { setError(message); setNotice(''); }
  function guarded(action: () => void, title: string, message: string, label: string, needsConfirmation = dirty) {
    if (lock.current) { report('Please wait for the current operation to finish.'); return; }
    if (needsConfirmation) setConfirm({ action, title, message, label });
    else action();
  }
  async function loadSource(side: Side, name: string, read: () => Promise<SourceFile>, editing = false) {
    if (lock.current) return;
    lock.current = true;
    const controller = new AbortController();
    task.current = controller;
    setBusy(`Loading ${name} locally...`);
    setError('');
    setNotice('');
    try {
      const source = await read();
      if (controller.signal.aborted) return;
      const next = { ...sources, [side]: source };
      let nextComparison: Comparison | null = null;
      if (next.left && next.right) {
        setBusy('Comparing files on your computer...');
        nextComparison = (await runComparison({ kind: 'compare', left: next.left.text, right: next.right.text }, controller.signal)).comparison;
      }
      if (controller.signal.aborted) return;
      setSources(next);
      setComparison(nextComparison);
      setChoices({});
      setManual(null);
      setActive(0);
      setPreview(null);
      if (editing) setTextDraft(null);
      if (next.left) {
        setSettings({ lineEnding: next.left.preferredEnding, bom: next.left.bom });
        setFilename(mergedFilename(next.left.name));
      }
      setNotice(nextComparison
        ? `Comparison ready. ${nextComparison.blocks.length} difference blocks.`
        : `${side === 'left' ? 'Left' : 'Right'} ${name === source.name && !/ (edited|pasted) text$/.test(name) ? 'file' : 'text'} loaded. Open, edit, or paste the other source to start comparing.`);
    } catch (failure) {
      if (!controller.signal.aborted) {
        const message = `Cannot load ${name}: ${errorMessage(failure)}`;
        if (editing) setTextError(message);
        else report(message);
      }
    } finally {
      if (task.current === controller) {
        task.current = null;
        lock.current = false;
        setBusy('');
      }
    }
  }
  function chooseFile(side: Side, file: File) {
    guarded(
      () => { void loadSource(side, file.name, () => readSource(file)); },
      'Replace source file?',
      'Loading another file resets the merge. Your result has changes that may not be saved. If the replacement fails, your current comparison and result will be kept.',
      'Replace source',
    );
  }
  function openText(side: Side) {
    if (lock.current) { report('Please wait for the current operation to finish.'); return; }
    setTextError('');
    setTextDraft({ side, text: sources[side]?.text ?? '' });
  }
  function closeText() {
    task.current?.abort();
    setTextDraft(null);
    setTextError('');
  }
  function applyText() {
    if (!textDraft || lock.current) return;
    setTextError('');
    let source: SourceFile;
    try { source = sourceFromText(textDraft.side, textDraft.text, 'edited'); }
    catch (failure) { setTextError(errorMessage(failure)); return; }
    guarded(
      () => { void loadSource(textDraft.side, source.name, () => Promise.resolve(source), true); },
      `Replace ${textDraft.side.toUpperCase()} with edited text?`,
      'This resets merge choices and manual edits after a successful comparison. Keep current work to return to your draft without losing anything.',
      'Replace source',
    );
  }
  async function pasteText(side: Side) {
    if (lock.current) { report('Please wait for the current operation to finish.'); return; }
    lock.current = true;
    const controller = new AbortController();
    task.current = controller;
    setBusy(`Reading clipboard for ${side.toUpperCase()}...`);
    setError('');
    setNotice('');
    let source: SourceFile | undefined;
    try {
      // Start the read in the click gesture, before awaiting a replacement confirmation.
      const text = await readClipboardText(controller.signal);
      if (controller.signal.aborted) return;
      if (text === '') {
        report('No clipboard text was returned. Nothing was loaded. Copy plain text or use Edit text to intentionally apply an empty source.');
      } else source = sourceFromText(side, text, 'pasted');
    } catch (failure) {
      if (!controller.signal.aborted) report(errorMessage(failure));
    } finally {
      if (task.current === controller) {
        task.current = null;
        lock.current = false;
        setBusy('');
      }
    }
    if (!source || controller.signal.aborted) return;
    const snapshot = source;
    guarded(
      () => { void loadSource(side, snapshot.name, () => Promise.resolve(snapshot)); },
      `Replace ${side.toUpperCase()} with clipboard text?`,
      'This resets merge choices and manual edits after a successful comparison. Your current result has changes that may not be saved.',
      'Replace source',
    );
  }
  function returnGuided() {
    guarded(
      () => setManual(null),
      'Discard manual edits?',
      'Returning to guided merge restores your previous left/right choices and discards manual changes. Download the result first if you need to keep it.',
      'Discard manual edits',
      manual !== null && manual !== guided,
    );
  }
  function resetMerge() {
    guarded(() => { setChoices({}); setManual(null); }, 'Reset merged result?', 'This restores the left file and discards your merge choices and manual edits.', 'Reset merge', dirty || manual !== null);
  }
  async function openPreview() {
    if (!sources.left || !sources.right || lock.current) return;
    lock.current = true;
    const controller = new AbortController();
    task.current = controller;
    setPreviewOpen(true);
    setPreview(null);
    setPreviewError('');
    setPreviewActive(0);
    setBusy('Temporarily formatting and comparing JSON...');
    try {
      const response = await runComparison({ kind: 'json', left: sources.left.text, right: sources.right.text }, controller.signal);
      if (!controller.signal.aborted) setPreview(response);
    } catch (failure) {
      if (!controller.signal.aborted) setPreviewError(errorMessage(failure));
    } finally {
      if (task.current === controller) { task.current = null; lock.current = false; setBusy(''); }
    }
  }
  function closePreview() {
    task.current?.abort();
    task.current = null;
    lock.current = false;
    setBusy('');
    setPreviewOpen(false);
  }
  function exportFile() {
    const invalid = validateFilename(filename);
    if (invalid) { setExportError(invalid); return; }
    try {
      downloadResult(result, filename, settings);
      setExportOpen(false);
      setNotice('Download requested. Check your browser downloads for completion. Your result remains here; unsaved-work protection stays on because the browser cannot confirm a completed save.');
    } catch (failure) {
      setExportError(`Could not start the download: ${errorMessage(failure)}`);
    }
  }
  const settingsControls: ReactNode = <div className="output-settings">
    <label>Line breaks
      <select aria-label="Output line breaks" value={settings.lineEnding} disabled={Boolean(busy)} onChange={(event) => setSettings({ ...settings, lineEnding: event.target.value as LineEnding })}>
        <option value="LF">LF (Unix / macOS)</option>
        <option value="CRLF">CRLF (Windows)</option>
        <option value="CR">CR (legacy Mac)</option>
      </select>
    </label>
    <label className="check-label"><input type="checkbox" checked={settings.bom} disabled={Boolean(busy)} onChange={(event) => setSettings({ ...settings, bom: event.target.checked })} />Include UTF-8 BOM</label>
  </div>;

  return <div className="app-shell">
    <header className="app-header">
      <a className="brand" href="#main" aria-label="Diffy home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>diffy<span className="brand-tag">LOCAL FILE COMPARE</span></a>
      <span className="privacy-pill"><span />Private by design</span>
    </header>
    <main id="main">
      <div className="page-heading">
        <div><p className="eyebrow">A LITTLE CLARITY, LINE BY LINE</p><h1>{comparison ? 'Find the difference.' : 'Your files. Your computer.'}</h1>
          <p className="intro">Compare two text files. Keep the changes that matter.<br className="mobile-break" /> Nothing leaves this browser tab.</p>
        </div>
        <div className="local-note"><span className="local-icon" aria-hidden="true">[=]</span><span>No uploads. No accounts.<br /><strong>Just your files, side by side.</strong></span></div>
      </div>
      <div className="files-grid">
        {(['left', 'right'] as const).map((side) => <FileCard
          key={side}
          side={side}
          source={sources[side]}
          showPreview={!comparison}
          disabled={Boolean(busy)}
          onFile={(file) => chooseFile(side, file)}
          onError={report}
          onEdit={() => openText(side)}
          onPaste={() => { void pasteText(side); }}
        />)}
      </div>
      {error && <div className="alert error-alert" role="alert" tabIndex={-1} ref={errorRef}>
        <div><strong>Something needs your attention</strong><p>{error}</p></div>
        <button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}>X</button>
      </div>}
      <div className="activity" role="status" aria-live="polite">
        {busy ? <><span className="spinner" />{busy}</> : notice}
      </div>
      {comparison ? <>
        <div className="section-heading">
          <h2>Compare <span className="muted">& merge</span></h2>
          <button className="small-button" disabled={Boolean(busy)} onClick={() => { void openPreview(); }}>Temporary JSON format (A-Z)</button>
        </div>
        {(sources.left?.lineEnding !== sources.right?.lineEnding || sources.left?.bom !== sources.right?.bom || sources.left?.lineEnding === 'Mixed') && <p className="metadata-warning">
          Source formatting differs or contains mixed line breaks. Comparison normalizes line breaks; output uses the settings below. BOM is encoding metadata, not a content difference.
        </p>}
        <DiffView
          comparison={comparison}
          active={active}
          onActive={setActive}
          choices={choices}
          onChoose={(block, side) => { if (!busy && manual === null) setChoices({ ...choices, [block]: side }); }}
          disabled={Boolean(busy) || manual !== null}
        />
        <section className="result-section" aria-labelledby="result-heading">
          <div className="section-heading">
            <div className="result-title"><h2 id="result-heading">Merged result</h2><span className="mode-pill">{manual === null ? 'GUIDED' : 'MANUAL'}</span>{dirty && <span className="unsaved">Not yet saved</span>}</div>
            <div className="button-group">
              <button className="small-button" disabled={Boolean(busy)} onClick={resetMerge}>Reset merge</button>
              {manual === null
                ? <button className="small-button" disabled={Boolean(busy)} onClick={() => setManual(guided)}>Edit result freely</button>
                : <button className="small-button" disabled={Boolean(busy)} onClick={returnGuided}>Return to guided merge</button>}
              <button className="primary-button" disabled={Boolean(busy)} onClick={() => { setExportError(''); setExportOpen(true); }}>Download merged file</button>
            </div>
          </div>
          <ResultMetadata text={result} settings={settings} />
          {manual !== null && <div className="alert info-alert"><p>Manual mode: left/right choices are paused to protect your edits. Returning to guided mode may discard manual changes.</p></div>}
          <label className="sr-only" htmlFor="merged-text">Merged text</label>
          <textarea
            ref={editor}
            id="merged-text"
            className={`result-editor ${manual === null ? 'read-only-editor' : ''}`}
            value={result}
            readOnly={manual === null || Boolean(busy)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            onChange={(event) => setManual(normalizeNewlines(event.target.value))}
            aria-describedby="result-help"
          />
          <div className="result-bottom">
            <p id="result-help">{manual === null ? 'Starts from the left file. Choose each difference above, or edit the result freely.' : 'Edit the complete result here. Normal text editing and undo are available.'}<br />Your original files are never modified.</p>
            {settingsControls}
          </div>
        </section>
      </> : <div className="getting-started"><span className="step-number">01</span><p>{sources.left || sources.right ? 'One source ready. Open, edit, or paste the other to compare.' : 'Open, drop, edit, or paste text into each side to begin.'}<br /><span className="muted">Source code, JSON, Markdown, logs, CSV, and other UTF-8 text.</span></p></div>}
    </main>
    <footer><span>diffy / made for local changes</span><span>5 MiB & 50,000 lines per file <span className="footer-dot">/</span> UTF-8 text only</span></footer>
    {textDraft && <Dialog title={`Edit text - ${textDraft.side.toUpperCase()}`} onClose={closeText}>
      <form onSubmit={(event) => { event.preventDefault(); applyText(); }}>
        <p className="dialog-copy">Type, copy, paste, and edit this source. Nothing changes until you apply. Text stays in this browser; no clipboard-read permission is needed.</p>
        <label className="field-label">{textDraft.side.toUpperCase()} source text
          <textarea
            autoFocus
            className="source-editor"
            value={textDraft.text}
            readOnly={Boolean(busy)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            onChange={(event) => { setTextDraft({ ...textDraft, text: event.target.value }); setTextError(''); }}
            onPaste={(event) => {
              if (!event.clipboardData.types.includes('text/plain')) {
                event.preventDefault();
                setTextError('The clipboard does not contain plain text. Copy text and paste again.');
              }
            }}
          />
        </label>
        <p className="muted small-copy">{new TextEncoder().encode(textDraft.text).byteLength.toLocaleString()} UTF-8 bytes / {countLines(normalizeNewlines(textDraft.text)).toLocaleString()} lines. Up to 5 MiB and 50,000 lines. Empty text is valid. Browser editing may normalize line breaks.</p>
        {textError && <p className="inline-error" role="alert">{textError}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={closeText}>Cancel</button>
          <button type="submit" className="primary-button" disabled={Boolean(busy)}>Apply text to {textDraft.side.toUpperCase()}</button>
        </div>
      </form>
    </Dialog>}
    {confirm && <Dialog title={confirm.title} onClose={() => setConfirm(null)}>
      <p className="dialog-copy">{confirm.message}</p>
      <div className="dialog-actions">
        <button autoFocus onClick={() => setConfirm(null)}>Keep current work</button>
        <button className="danger-button" onClick={() => { const action = confirm.action; setConfirm(null); action(); }}>{confirm.label}</button>
      </div>
    </Dialog>}
    {exportOpen && <Dialog title="Download merged file" onClose={() => setExportOpen(false)}>
      <form onSubmit={(event) => { event.preventDefault(); exportFile(); }}>
        <p className="dialog-copy">Save a separate copy. Neither source file will be overwritten by this app.</p>
        <label className="field-label">Output filename<input autoFocus value={filename} onChange={(event) => { setFilename(event.target.value); setExportError(''); }} required maxLength={200} aria-invalid={Boolean(exportError)} /></label>
        {settingsControls}
        <ResultMetadata text={result} settings={settings} />
        {exportError && <p className="inline-error" role="alert">{exportError}</p>}
        <p className="muted small-copy">Final newline is preserved from the result. Your browser controls the download location and any Save As prompt.</p>
        <div className="dialog-actions"><button type="button" onClick={() => setExportOpen(false)}>Cancel</button><button type="submit" className="primary-button">Download</button></div>
      </form>
    </Dialog>}
    {previewOpen && <Dialog title="Temporary JSON comparison - A-Z" onClose={closePreview} wide>
      <div className="alert info-alert"><p><strong>TEMPORARY / READ-ONLY.</strong> Object keys are sorted at every depth; array order and values are unchanged. Original files, merge choices, manual edits, and downloads are untouched.</p></div>
      {previewError ? <p role="alert" className="alert error-alert">{previewError}</p> : preview ? <>
        <p className="preview-meta">Two-space indentation / alphabetical object keys / preview line numbers only</p>
        <DiffView comparison={preview.comparison} active={previewActive} onActive={setPreviewActive} preview />
      </> : <p className="preview-loading" role="status"><span className="spinner" /> Formatting temporary copies on your computer...</p>}
      <div className="dialog-actions"><button onClick={closePreview}>Close preview</button></div>
    </Dialog>}
  </div>;
}
