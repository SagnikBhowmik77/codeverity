// Source files in the browser. The server (server/src/languages.ts, routes/reviews.ts) checks the
// same rules again; these copies only give quicker answers.

export const LANGUAGES = {
  javascript: { label: 'JavaScript', extensions: ['js', 'mjs', 'cjs', 'jsx'] },
  typescript: { label: 'TypeScript', extensions: ['ts', 'mts', 'cts', 'tsx'] },
  python: { label: 'Python', extensions: ['py', 'pyi'] },
  java: { label: 'Java', extensions: ['java'] },
  cpp: { label: 'C++', extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h', 'ino'] },
  go: { label: 'Go', extensions: ['go'] },
  rust: { label: 'Rust', extensions: ['rs'] },
  csharp: { label: 'C#', extensions: ['cs'] },
  php: { label: 'PHP', extensions: ['php'] },
  kotlin: { label: 'Kotlin', extensions: ['kt', 'kts'] },
  swift: { label: 'Swift', extensions: ['swift'] },
  sql: { label: 'SQL', extensions: ['sql'] },
  html: { label: 'HTML', extensions: ['html', 'htm'] },
  css: { label: 'CSS', extensions: ['css'] },
  shell: { label: 'Shell script', extensions: ['sh', 'bash', 'zsh', 'ksh', 'ps1', 'psm1', 'bat', 'cmd'] },
  docker: { label: 'Dockerfile', extensions: ['dockerfile'] },
  docs: { label: 'Text', extensions: ['md', 'markdown', 'rst'] },
  config: { label: 'Settings file', extensions: ['prisma', 'json', 'yml', 'yaml', 'toml', 'ini', 'env', 'xml', 'properties', 'gradle'] },
} as const;
export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_IDS = Object.keys(LANGUAGES) as Language[];

// Kinds that hold programs, with functions to test and explain.
export const isProgram = (l: Language) => !['sql', 'html', 'css', 'docker', 'config', 'docs', 'shell'].includes(l);
// Known by their whole name.
const NAMES: [RegExp, Language][] = [[/^(dockerfile|containerfile)(\..+)?$/i, 'docker'], [/^(requirements[\w-]*\.txt|go\.mod|gemfile|\.env(\..+)?|pipfile)$/i, 'config']];

export const MAX_FILES = 60;
export const MAX_FILE_BYTES = 200_000;
export const MAX_TOTAL_BYTES = 2_000_000;
const MAX_ZIP_BYTES = 30_000_000;
export const ACCEPT = LANGUAGE_IDS.flatMap((l) => LANGUAGES[l].extensions.map((e) => `.${e}`)).concat('.zip', '.ipynb', '.txt', '.mod').join(',');

export function languageOf(fileName: string): Language | null {
  const named = NAMES.find(([test]) => test.test(fileName.split('/').pop()!));
  if (named) return named[1];
  const ext = /\.([a-z]+\d?)$/i.exec(fileName)?.[1].toLowerCase();
  return LANGUAGE_IDS.find((l) => (LANGUAGES[l].extensions as readonly string[]).includes(ext ?? '')) ?? null;
}

// snippet.js -> snippet.py
export const withLanguage = (fileName: string, language: Language) =>
  language === 'docker' ? 'Dockerfile' : `${fileName.replace(/\.[^./]*$/, '') || 'snippet'}.${LANGUAGES[language].extensions[0]}`;

// The next free name: snippet.py, snippet-2.py, ...
export function freeName(language: Language, taken: string[]): string {
  for (let n = 1; ; n += 1) {
    const name = language === 'docker' && n > 1 ? `Dockerfile.${n}` : withLanguage(n === 1 ? 'snippet' : `snippet-${n}`, language);
    if (!taken.includes(name)) return name;
  }
}

export type ReadResult = { ok: true; name: string; content: string } | { ok: false; problem: string };

// Folders with other people's code or made by tools, and lists nobody writes by hand.
const SKIP = /(^|\/)(node_modules|\.git|\.next|\.venv|venv|env|__pycache__|dist|build|out|target|vendor|bin|obj|coverage|\.idea|\.vscode|__MACOSX)\/|(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock)$|\.min\.(js|css)$|(^|\/)\._/i;

// The code cells of a notebook as one Python file, with a comment where each cell starts.
function fromNotebook(name: string, text: string): ReadResult {
  try {
    const book = JSON.parse(text) as { cells?: { cell_type: string; source: string | string[] }[]; metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } } };
    const language = book.metadata?.language_info?.name ?? book.metadata?.kernelspec?.language ?? 'python';
    if (!/^python/i.test(language)) return { ok: false, problem: `${name} is a notebook in ${language}. Only Python notebooks can be read.` };
    const cells = (book.cells ?? []).filter((c) => c.cell_type === 'code').map((c) => (Array.isArray(c.source) ? c.source.join('') : c.source));
    // Lines such as "%matplotlib inline" and "!pip install" are for the notebook, not Python.
    const code = cells.map((c, i) => `# --- cell ${i + 1} ---\n${/^\s*%%/.test(c) ? c.replace(/^/gm, '# ') : c.replace(/^(\s*)([%!].*)$/gm, '$1pass  # $2')}`).join('\n\n');
    return cells.some((c) => c.trim()) ? { ok: true, name: name.replace(/\.ipynb$/i, '.py'), content: `${code}\n` } : { ok: false, problem: `${name} has no code cells.` };
  } catch { return { ok: false, problem: `${name} is not a notebook that can be read.` }; }
}

// Everything readable in a ZIP file. What was passed over comes back as one sentence.
async function readZip(file: File): Promise<ReadResult[]> {
  if (file.size > MAX_ZIP_BYTES) return [{ ok: false, problem: `${file.name} is larger than ${MAX_ZIP_BYTES / 1_000_000} MB.` }];
  const { unzip } = await import('fflate');
  let passed = 0, room = 40_000_000;
  const data = new Uint8Array(await file.arrayBuffer());
  let entries: Record<string, Uint8Array>;
  try {
    entries = await new Promise((resolve, reject) => {
      unzip(data, {
        // Asked before anything is unpacked, so a small file cannot blow up into gigabytes.
        filter: ({ name, originalSize }) => {
          if (name.endsWith('/') || SKIP.test(name)) return false;
          const ok = (/\.ipynb$/i.test(name) ? originalSize <= 10_000_000 : languageOf(name) !== null && originalSize <= MAX_FILE_BYTES) && (room -= originalSize) > 0;
          if (!ok) passed += 1;
          return ok;
        },
      }, (err, all) => (err ? reject(err) : resolve(all)));
    });
  } catch { return [{ ok: false, problem: `${file.name} could not be opened. Is it a ZIP file without a password?` }]; }
  // Projects are often packed with one folder around everything.
  const names = Object.keys(entries).sort();
  const first = names[0]?.split('/')[0];
  const root = first && names.every((n) => n.startsWith(`${first}/`)) ? first.length + 1 : 0;
  // Programs before settings, because a review takes a limited number of files.
  const rank = (n: string) => { const l = languageOf(n); return l === null || isProgram(l) ? 0 : l === 'config' || l === 'docs' ? 2 : 1; };
  names.sort((a, b) => rank(a) - rank(b));
  const results = await Promise.all(names.map((n) => readSourceFile(new File([entries[n] as BlobPart], 'part'), n.slice(root))));
  if (!names.length) return [{ ok: false, problem: `${file.name} has no code CodeVerity can read.` }];
  if (passed) results.push({ ok: false, problem: `${file.name}: ${passed} ${passed === 1 ? 'file was' : 'files were'} passed over, because CodeVerity cannot read that kind or it is too large.` });
  return results;
}

export async function readSourceFiles(file: File): Promise<ReadResult[]> {
  return /\.zip$/i.test(file.name) ? readZip(file) : [await readSourceFile(file)];
}

// name: the path inside a ZIP file.
async function readSourceFile(file: File, name = file.name): Promise<ReadResult> {
  const notebook = /\.ipynb$/i.test(name);
  if (!notebook && !languageOf(name)) return { ok: false, problem: `${name} is not a kind of code CodeVerity can read.` };
  if (file.size > (notebook ? 10_000_000 : MAX_FILE_BYTES)) return { ok: false, problem: `${name} is larger than ${notebook ? '10 MB' : `${MAX_FILE_BYTES / 1000} KB`}.` };
  try {
    // fatal: refuse a file that is not UTF-8 text instead of silently garbling it.
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (content.includes('\0')) throw new Error('binary');
    if (notebook) return fromNotebook(name, content);
    return content.trim() ? { ok: true, name, content } : { ok: false, problem: `${name} is empty.` };
  } catch {
    return { ok: false, problem: `${name} could not be read as text. Save it as UTF-8 and try again.` };
  }
}
