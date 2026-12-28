export const LANGUAGES = ['javascript', 'typescript', 'python', 'java', 'cpp', 'go', 'rust', 'csharp', 'php', 'kotlin', 'swift', 'sql', 'html', 'css', 'docker', 'config', 'docs', 'shell'] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_NAMES: Record<Language, string> = { javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java', cpp: 'C++', go: 'Go', rust: 'Rust', csharp: 'C#', php: 'PHP', kotlin: 'Kotlin', swift: 'Swift', sql: 'SQL', html: 'HTML', css: 'CSS', docker: 'Dockerfile', config: 'Settings file', docs: 'Document', shell: 'Shell script' };
export const LANGUAGE_LIST = 'JavaScript, TypeScript, Python, Java, C++, Go, Rust, C#, PHP, Kotlin, Swift, SQL, HTML, CSS, a Dockerfile, a settings file, a shell script or a README';
// Kinds that hold programs, with functions to draw, test and explain.
export const isProgram = (l: Language) => !['sql', 'html', 'css', 'docker', 'config', 'docs', 'shell'].includes(l);

// The kinds of code that can run in the browser.
export const runs = (l: Language) => l === 'javascript' || l === 'typescript' || l === 'python';

// client/lib/files.ts has the same table for the upload button. The server's copy decides.
const EXTENSIONS: Record<Language, string[]> = {
  javascript: ['js', 'mjs', 'cjs', 'jsx'],
  typescript: ['ts', 'mts', 'cts', 'tsx'],
  python: ['py', 'pyi'],
  java: ['java'],
  cpp: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h', 'ino'],
  go: ['go'],
  rust: ['rs'],
  csharp: ['cs'],
  php: ['php'],
  kotlin: ['kt', 'kts'],
  swift: ['swift'],
  sql: ['sql'],
  html: ['html', 'htm'],
  css: ['css'],
  docker: ['dockerfile'],
  config: ['json', 'yml', 'yaml', 'toml', 'ini', 'env', 'xml', 'properties', 'gradle', 'prisma'],
  docs: ['md', 'markdown', 'rst'],
  shell: ['sh', 'bash', 'zsh', 'ksh', 'ps1', 'psm1', 'bat', 'cmd'],
};
// Known by their whole name.
const NAMES: [RegExp, Language][] = [[/^(dockerfile|containerfile)(\..+)?$/i, 'docker'], [/^(requirements[\w-]*\.txt|go\.mod|gemfile|\.env(\..+)?|pipfile)$/i, 'config']];

export function languageOf(fileName: string): Language | null {
  const base = fileName.split('/').pop()!;
  const named = NAMES.find(([test]) => test.test(base));
  if (named) return named[1];
  const ext = /\.([a-z]+\d?)$/i.exec(fileName)?.[1].toLowerCase();
  return LANGUAGES.find((l) => ext !== undefined && EXTENSIONS[l].includes(ext)) ?? null;
}
