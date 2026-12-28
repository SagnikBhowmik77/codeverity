'use client';

import Editor, { loader, type BeforeMount, type Monaco as MonacoApi } from '@monaco-editor/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { editor as MonacoEditor } from 'monaco-editor';
import { CodeLines } from '@/components/review/parts';
import { Tent } from '@/components/ui';
import type { Language } from '@/lib/files';
import { useLowData } from '@/lib/lowdata';

// Monaco is served by this app (scripts/copy-monaco.mjs), not from a CDN.
loader.config({ paths: { vs: '/monaco/vs' } });

// Monaco's own JavaScript checker would underline things CodeVerity reports itself.
export const beforeMount: BeforeMount = (monaco) => {
  const ts = monaco.languages.typescript;
  for (const defaults of [ts?.typescriptDefaults, ts?.javascriptDefaults]) {
    defaults?.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true, noSuggestionDiagnostics: true });
  }
  // The same colours as the rest of CodeVerity (app/globals.css).
  const theme = (name: string, base: 'vs' | 'vs-dark', c: Record<'back' | 'ink' | 'muted' | 'line' | 'keyword' | 'text' | 'number' | 'chosen', string>) => monaco.editor.defineTheme(name, {
    base, inherit: true,
    rules: [{ token: '', foreground: c.ink }, { token: 'keyword', foreground: c.keyword }, { token: 'string', foreground: c.text }, { token: 'number', foreground: c.number }, { token: 'comment', foreground: c.muted }, { token: 'type', foreground: c.ink }, { token: 'delimiter', foreground: c.ink }, { token: 'tag', foreground: c.keyword }, { token: 'attribute.name', foreground: c.number }],
    colors: { 'editor.background': `#${c.back}`, 'editor.foreground': `#${c.ink}`, 'editorLineNumber.foreground': `#${c.muted}`, 'editorLineNumber.activeForeground': `#${c.ink}`, 'editor.lineHighlightBorder': '#00000000', 'editor.lineHighlightBackground': '#00000000', 'editorIndentGuide.background1': `#${c.line}`, 'editor.selectionBackground': `#${c.chosen}`, 'scrollbar.shadow': '#00000000', 'editorGutter.background': `#${c.back}` },
  });
  theme('cv-light', 'vs', { back: 'ffffff', ink: '17171a', muted: '5c5c64', line: 'e6e6e2', keyword: '1f4fd8', text: '0f6436', number: '884a00', chosen: 'cfdafb' });
  theme('cv-dark', 'vs-dark', { back: '1d1d21', ink: 'f3f2ee', muted: 'a3a2ab', line: '34343a', keyword: '96b5ff', text: '7ad9a4', number: 'f7b45c', chosen: '3a4a78' });
};
// The font is downloaded with the page, so the editor measures its letters again when it is there.
export const codeFont = () => getComputedStyle(document.documentElement).getPropertyValue('--font-code') || 'monospace';
export const afterFont = (monaco: MonacoApi) => { void document.fonts.load(`14px ${codeFont()}`).then(() => monaco.editor.remeasureFonts(), () => {}); };

// Dark or light, following both the choice in Settings and the device.
export function watchTheme(onChange: () => void) {
  const device = window.matchMedia('(prefers-color-scheme: dark)');
  const chosen = new MutationObserver(onChange);
  chosen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  device.addEventListener('change', onChange);
  return () => {
    chosen.disconnect();
    device.removeEventListener('change', onChange);
  };
}
export const isDark = () => (document.documentElement.dataset.theme ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';

// The names Monaco knows them by, where they differ from ours.
export const monacoLanguage = (language: Language | null, fileName = '') =>
  (language === 'shell' ? (/\.psm?1$/i.test(fileName) ? 'powershell' : /\.(bat|cmd)$/i.test(fileName) ? 'bat' : 'shell') : language === 'docker' ? 'dockerfile' : language === 'docs' ? 'markdown' : language !== 'config' ? language ?? 'plaintext' : /\.(json)$/i.test(fileName) ? 'json' : /\.ya?ml$/i.test(fileName) ? 'yaml' : /\.xml$/i.test(fileName) ? 'xml' : 'ini');

// With a number it is an evidence marker, which belongs to the finding with that number.
export type Mark = { line: number; serious: boolean; message: string; id?: string; n?: number };

type Props = {
  // Identifies the file, so each one keeps its own undo history and scroll position.
  path: string;
  label: string;
  language: Language | null;
  value: string;
  onChange?: (value: string) => void;
  // Scrolls to this line; a new object scrolls again even to the same line.
  goTo?: { line: number } | null;
  // Lines to underline, with the reason shown on hover.
  marks?: Mark[];
  picked?: string | null; // the mark that is open
  onPick?: (id: string) => void;
  onMove?: () => void; // the code scrolled or was laid out again
};

// Fills its container, which needs a height. Read-only without onChange.
export function CodeEditor(props: Props) {
  return useLowData() ? <PlainEditor {...props} /> : <Monaco {...props} />;
}

// For low-data mode: a text box to write in, numbered lines to read.
function PlainEditor({ label, value, onChange, goTo, marks, picked, onPick }: Props) {
  if (onChange) return <textarea aria-label={label} spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" className="absolute inset-0 h-full w-full resize-none bg-page p-3 font-mono text-base text-ink sm:text-sm" value={value} onChange={(e) => onChange(e.target.value)} />;
  const at = new Map((marks ?? []).map((m) => [m.line, m]));
  return <CodeLines code={value} label={label} at={goTo?.line} className="absolute inset-0 !rounded-none !border-0" tone={(n) => (at.has(n) ? (at.get(n)!.id === picked && picked ? '!bg-mark !text-on-mark' : 'bg-mark/20') : '')} onLine={onPick && ((n) => { const id = at.get(n)?.id; if (id) onPick(id); })} note={(n) => at.has(n) && at.get(n)!.n ? <Tent n={at.get(n)!.n!} className="text-base" /> : at.has(n) && <span className={`font-sans text-xs ${at.get(n)!.serious ? 'text-danger' : 'text-warn'}`}>{at.get(n)!.message.replaceAll('`', '')}</span>} />;
}

function Monaco({ path, label, language, value, onChange, goTo, marks, picked, onPick, onMove }: Props) {
  const dark = useSyncExternalStore(watchTheme, isDark, () => false);
  const editor = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const [monaco, setMonaco] = useState<MonacoApi | null>(null);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (!monaco || !model || !marks) return;
    monaco.editor.setModelMarkers(model, 'codeverity', marks.filter((m) => !m.n && m.line <= model.getLineCount()).map((m) => ({
      startLineNumber: m.line, endLineNumber: m.line, startColumn: model.getLineFirstNonWhitespaceColumn(m.line) || 1, endColumn: model.getLineMaxColumn(m.line),
      message: m.message, severity: m.serious ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
    })));
    const tents = editor.current!.createDecorationsCollection(marks.filter((m) => m.n && m.line <= model.getLineCount()).flatMap((m) => {
      const [end, on] = [model.getLineMaxColumn(m.line), m.id === picked];
      return [
        { range: new monaco.Range(m.line, 1, m.line, 1), options: { isWholeLine: true, className: on ? 'cv-line-on' : 'cv-line', zIndex: on ? 2 : 1, hoverMessage: { value: m.message }, overviewRuler: { color: '#ffd02e', position: monaco.editor.OverviewRulerLane.Full } } },
        { range: new monaco.Range(m.line, end, m.line, end), options: { showIfCollapsed: true, after: { content: String(m.n), inlineClassName: `cv-tent cv-n-${m.n} ${on ? 'cv-tent-on' : ''}`, inlineClassNameAffectsLetterSpacing: true } } },
      ];
    }));
    return () => tents.clear();
  }, [monaco, marks, path, picked]);

  // The newest handlers, so the editor does not have to be told about each one.
  const told = useRef({ marks, onPick, onMove });
  useEffect(() => { told.current = { marks, onPick, onMove }; });
  useEffect(() => {
    const e = editor.current;
    if (!monaco || !e) return;
    const heard = [
      e.onMouseDown((event) => {
        const here = (told.current.marks ?? []).filter((m) => m.id && m.line === event.target.position?.lineNumber);
        const n = event.target.element?.className.match(/cv-n-(\d+)/)?.[1];
        const mark = here.find((m) => String(m.n) === n) ?? here[0];
        if (!mark) return;
        setTimeout(() => e.setPosition({ lineNumber: mark.line, column: 1 })); // the caret would cover the number
        told.current.onPick?.(mark.id!);
      }),
      e.onDidScrollChange(() => told.current.onMove?.()),
      e.onDidLayoutChange(() => told.current.onMove?.()),
    ];
    return () => heard.forEach((h) => h.dispose());
  }, [monaco]);

  useEffect(() => {
    if (!goTo || !editor.current) return;
    editor.current.revealLineInCenter(goTo.line);
    editor.current.setPosition({ lineNumber: goTo.line, column: 1 });
    if (!onPick) editor.current.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo, monaco]);

  return (
    <div className="absolute inset-0">
      <Editor
        path={path}
        language={monacoLanguage(language, path)}
        value={value}
        onChange={(v) => onChange?.(v ?? '')}
        beforeMount={beforeMount}
        onMount={(e, m) => { editor.current = e; afterFont(m); setMonaco(m); }}
        theme={dark ? 'cv-dark' : 'cv-light'}
        loading={<p className="text-sm text-muted">Loading the editor…</p>}
        options={{
          readOnly: !onChange,
          renderValidationDecorations: 'on', // otherwise read-only code gets no underlines
          ariaLabel: `${label}. Press Control+M to let Tab leave the editor.`,
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontFamily: codeFont(),
          fontSize: 14,
          lineHeight: onPick ? 25 : 22,
          wordWrap: onPick ? 'on' : 'off', // so a marker at the end of a long line is always in sight
          wrappingIndent: 'indent',
          folding: !onPick,
          stickyScroll: { enabled: !onPick },
          bracketPairColorization: { enabled: false },
          matchBrackets: onPick ? 'never' : 'always',
          renderLineHighlight: 'none',
          occurrencesHighlight: 'off',
          lineNumbersMinChars: 3,
          padding: { top: 12, bottom: 12 },
          fixedOverflowWidgets: true,
        }}
      />
    </div>
  );
}
