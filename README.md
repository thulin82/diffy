# Diffy

A private, local browser workspace for comparing text files or clipboard text and composing a separate merged file. Sources stay in memory in your browser tab; nothing is uploaded. No account, remote API, analytics, remote fonts, or cloud services.

## Run locally

Install [Node.js](https://nodejs.org/) 22.13+ (or 20.19+), then run these commands from this repository:

```powershell
npm install
npm run dev
```

Open the localhost URL printed by Vite. The server binds to `127.0.0.1`, not your network interface. Dependencies are downloaded during installation; file operations at runtime do not require internet access.

For an optimized build:

```powershell
npm run build
npm run preview
```

## Compare and merge

1. Use **Open left file** and **Open right file**, drop one file into each pane, or use **Edit text** / **Paste text into LEFT/RIGHT**. Files and text can be mixed freely. Canceling a picker leaves your sources unchanged.
2. Read the aligned comparison and navigate with **Previous** / **Next**. Red line-number labels indicate removed lines; green labels indicate added lines. The active difference is outlined. Text is never uppercased or decorated with inline markers.
3. Use **Use left** / **Use right** for each block. The merged result starts from the left file. **Edit result freely** enters manual mode and pauses block choices to protect your edits. Returning to guided mode or resetting prompts before discarding work.
4. Choose output line breaks and UTF-8 BOM settings. The result always shows current encoding, line breaks, line count, and final-newline status.
5. **Download merged file** creates a separate UTF-8 download. Your browser determines the destination and whether to show a Save As dialog. The app never requests filesystem write access or overwrites source files.

The browser cannot report whether a download ultimately finishes or is canceled. Diffy says **Download requested**, retains your result, and conservatively keeps unsaved-work warnings for changed content/settings. Do not close the tab until you have checked your download. Files and edits are **not persisted across a reload**.

### Edit text and direct clipboard input

Both empty and loaded panes have two independent actions:

- **Edit text** opens a draft of that side's current text (or empty). Type, select/copy, paste normally, and edit freely. **Apply text** validates and replaces only that source; **Cancel** or Escape leaves the workspace unchanged. This route needs no clipboard-read permission. Empty text can be applied intentionally.
- **Paste text into LEFT/RIGHT** reads plain text directly on that button click, without opening a text editor. Your browser may request clipboard permission; secure localhost supports the required browser context. Denied, unavailable, failed, or timed-out reads leave your work unchanged and suggest **Edit text** for manual paste. An empty/non-text read does not silently replace a source.

Both routes enforce the same UTF-8 byte/line limits and unsaved-merge confirmation as files. Failed validation or comparison preserves the old sources and merged result; an editor draft also remains available for correction. Direct reads time out after ten seconds, and late responses cannot overwrite newer work. No background clipboard reads or automatic clipboard writes occur.

Sources are labeled **Left/Right edited text** or **Left/Right pasted text**, with their actual UTF-8 size, line-break metadata, and line count. Case, whitespace and final-newline presence are retained; browser text editing may normalize original clipboard line endings. Text sources do not claim a detected original file encoding or BOM. A leading U+FEFF in text is retained as content. The download gets a separate safe default name, such as `left-pasted.merged.txt`.

### Temporary alphabetical JSON comparison

**Temporary JSON format (A-Z)** opens a read-only comparison of temporary copies:

- Recursively sorts object keys using deterministic ordinal (case-sensitive, locale-independent) ordering, with two-space indentation.
- Keeps array order and exact numeric literals, including large integers, `-0`, and exponents; retains string escapes.
- Rejects invalid JSON, comments, trailing commas, and duplicate keys, including escape-equivalent duplicate names.
- Uses independent difference counts/navigation. Closing it restores your original comparison, active block, merge choices, and manual result. It never changes export contents.

Only whitespace and object-key order are normalized, not numeric notation or string escape representations. JSON that differs only in those representations may still show text differences.

## Supported files and limits

- UTF-8 text with or without a BOM; source code, JSON, Markdown, logs, CSV, and other text. File extensions are unrestricted.
- At most **5 MiB (5,242,880 bytes)** and **50,000 lines** per source, including empty files. Invalid UTF-8 and binary control characters are explicitly rejected.
- LF, CRLF, CR, and mixed input line endings are recognized. Comparison normalizes them to LF; line endings and BOM are visible metadata, not content differences. Export uses one explicitly selected line-ending format (default: the left source's most frequent ending) and BOM setting.
- Empty text has zero lines. A terminating newline does not create an extra phantom line. Missing final newlines remain meaningful differences and are preserved in output.
- Worker computation has a **two-second budget**, plus a **four-second watchdog** including worker startup/communication. Expensive comparisons fail explicitly; the last completed comparison and result remain intact.
- JSON preview also bounds formatted output to 5 MiB / 50,000 lines and nesting to 128 levels. Extremely nested or expanded JSON fails safely.
- Diff rows are virtualized. Both panes scroll vertically together and horizontally independently. Small desktop viewports remain usable, but a wide desktop window is recommended.
- Current desktop Chrome, Edge, and Firefox support the browser APIs used. Automated end-to-end coverage runs in Chromium.

Binary/image comparison, three-way merging, legacy text encodings, directory comparison, source overwrite, and persistent file storage are not supported. **Installable PWA / offline app-shell caching is planned for a later release**, not included in this version.

## Tests

```powershell
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

The browser tests build the production app and start/stop their own preview server on `127.0.0.1:4175`. They cover pickers, drag-and-drop, editable source drafts, direct clipboard reads (including real Chromium clipboard access), permissions/timeouts, comparison/merge/editing, exact exported bytes, errors and unsaved-work protection, temporary JSON previews, virtualization, and no source-content network requests.

## Visual plan

The reviewed requirements, traceable plan JSON, self-contained review HTML, and standalone clickable prototype are in [`plans/local-file-diff`](plans/local-file-diff). The review prototype is illustrative, not the running app.

The approved original plan and **BR-11** are implemented, including separate editable-text and direct-clipboard actions on both panels. PWA installation remains deferred.

Implementation uses React and TypeScript with Vite, `diff` for bounded line comparison, `@tanstack/react-virtual` for rows, and `jsonc-parser` for a lossless JSON syntax tree. Processing is browser-only; the localhost server serves application assets, not file contents.
