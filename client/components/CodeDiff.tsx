'use client';

import { DiffEditor } from '@monaco-editor/react';
import { useSyncExternalStore } from 'react';
import { CodeLines } from '@/components/review/parts';
import type { Language } from '@/lib/files';
import { useLowData } from '@/lib/lowdata';
import { afterFont, beforeMount, codeFont, isDark, monacoLanguage, watchTheme } from './CodeEditor';

type Props = { path: string; language: Language; before: string; after: string };

// The two versions side by side, or as one column when there is little room. Needs a height.
export function CodeDiff({ path, language, before, after }: Props) {
  const dark = useSyncExternalStore(watchTheme, isDark, () => false);
  const low = useLowData();
  if (low) return <PlainDiff before={before} after={after} />;
  return (
    <div className="absolute inset-0">
      <DiffEditor
        original={before}
        modified={after}
        language={monacoLanguage(language, path)}
        originalModelPath={`${path}/before`}
        modifiedModelPath={`${path}/after`}
        // Otherwise Monaco complains that the text went away before the editor did.
        keepCurrentOriginalModel
        keepCurrentModifiedModel
        beforeMount={beforeMount}
        onMount={(_, monaco) => afterFont(monaco)}
        theme={dark ? 'cv-dark' : 'cv-light'}
        loading={<p className="text-muted">Loading the comparison…</p>}
        options={{
          readOnly: true,
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontFamily: codeFont(), fontSize: 14,
          lineNumbersMinChars: 3,
          renderSideBySideInlineBreakpoint: 760,
          renderOverviewRuler: false,
          hideUnchangedRegions: { enabled: true },
        }}
      />
    </div>
  );
}

// Both versions as plain lines. What is only in one of them is coloured.
function PlainDiff({ before, after }: { before: string; after: string }) {
  const [a, b] = [new Set(before.split('\n')), new Set(after.split('\n'))];
  const rows = [before.split('\n'), after.split('\n')];
  return (
    <div className="absolute inset-0 grid grid-rows-2 gap-2 p-2 lg:grid-cols-2 lg:grid-rows-1">
      <CodeLines code={before} label="Before" className="h-full" tone={(n) => (b.has(rows[0][n - 1]) ? '' : 'bg-danger/10 text-danger')} />
      <CodeLines code={after} label="After" className="h-full" tone={(n) => (a.has(rows[1][n - 1]) ? '' : 'bg-data/15 text-good')} />
    </div>
  );
}
