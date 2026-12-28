// Shell scripts: Bash and its relatives, PowerShell, and Windows batch files. The commands that
// destroy things come first, because nobody gets a second chance with those.
import { rule, type Hit, type RuleInfo } from './types.ts';

type Rule = [id: string, test: RegExp, about: RuleInfo, unless?: RegExp];
const WIPE = (title: string, why: string, fix: string) => rule('runtime', 'critical', title, why, fix);
const VARIABLE = /\$\{?\w+/;

const BASH: Rule[] = [
  ['wipe-root', /\brm\s+(?:-\S+\s+)*-\w*[rR]\w*\s+(?:-\S+\s+)*(["']?)(?:\/|~|\$HOME|\/\*|~\/\*)\1\/?\*?(?:\s|;|&|$)/, WIPE('Deletes everything', 'This removes the whole disk or your whole home folder, without asking.', 'Name the exact folder to delete.')],
  ['wipe-disk', /\b(?:mkfs(?:\.\w+)?|wipefs|fdisk|parted)\b|\bdd\b[^#\n]*\bof=\/dev\/|>\s*\/dev\/(?:sd|nvme|hd|disk)\w*/, WIPE('Writes over a whole disk', 'Everything on that disk is gone, and a wrong letter hits the wrong disk.', 'Ask for a yes first, and check that the target is the one you mean.')],
  ['fork-bomb', /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}/, WIPE('Starts itself for ever', 'The computer freezes within seconds.', 'Remove it.')],
  ['database-gone', /\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE)\b(?!\s+IF\s+EXISTS\s+tmp)/i, rule('runtime', 'high', 'Deletes data from a database', 'If the script runs against the wrong server, the data is gone.', 'Make a backup first, and stop if the server is the live one.')],
  ['pipe-shell', /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:ba|z|k)?sh\b/, rule('security', 'high', 'Runs a script straight from the internet', 'Whatever the other side sends today is run on this computer.', 'Download it, read it or check its sum, then run it.')],
  ['chmod-777', /\bchmod\s+(?:-\S+\s+)*0?777\b/, rule('security', 'high', 'Everybody may change these files', 'Any program or person on the computer can replace them.', 'Give only the rights that are needed, such as 755 or 644.')],
  ['eval', /(?:^|[;&|]\s*)eval\s+.*\$/, rule('security', 'high', 'Runs text as a command', 'If any part of the text comes from outside, it can be any command.', 'Call the command directly, with its values in quotes.')],
  ['force-push', /\bgit\s+push\b[^#\n]*(?:\s--force(?!-with-lease)\b|\s-f\b)/, rule('practice', 'medium', 'Writes over the history on the server', 'Work that others pushed in the meantime disappears.', 'Use --force-with-lease.')],
  ['hard-reset', /\bgit\s+(?:reset\s+--hard|clean\s+-\w*f)/, rule('practice', 'medium', 'Throws away changes that were not committed', 'They cannot be brought back.', 'Run git stash first, or ask before doing it.')],
  ['password', /(?:^|\s)(?:-p|--password[= ])(["']?)(?!\s|\$|["']?\$)[^\s"'$-]{4,}\1/, rule('security', 'high', 'Password in the command', 'Other people on the computer can see it in the list of running programs, and it stays in the history.', 'Read it from a protected file or an environment variable.'), /\b(?:mkdir|cp|ssh|scp|nc|nmap|docker|podman|tar|install|read|ps|grep|patch|unzip)\b/],
  ['insecure-download', /\b(?:curl\b[^|\n]*\s(?:-k|--insecure)\b|wget\b[^|\n]*--no-check-certificate)/, rule('security', 'high', 'Does not check who it talks to', 'Somebody in between can swap the download.', 'Remove the option, and fix the certificate instead.')],
  ['ls-loop', /\bfor\s+\w+\s+in\s+(?:\$\(\s*ls\b|`\s*ls\b)/, rule('runtime', 'medium', 'Goes through the output of ls', 'A file name with a space falls apart into two.', 'Write for f in *.txt; do.')],
  ['tmp', />\s*\/tmp\/[\w.-]+(?:\s|$)/, rule('security', 'low', 'Fixed name in /tmp', 'Somebody else can put a file or link there first.', 'Use $(mktemp).')],
];
const POWERSHELL: Rule[] = [
  ['wipe-root', /\bRemove-Item\b(?=[^\n]*-Recurse)[^\n]*(?:["']?[A-Z]:\\(?:Users|Windows)?["']?(?:\s|\*|$)|\$env:(?:USERPROFILE|SystemRoot|HOMEDRIVE)["']?(?:\s|\\?\*|$))/i, WIPE('Deletes everything', 'This removes a whole drive or your whole user folder.', 'Name the exact folder to delete.')],
  ['wipe-disk', /\b(?:Format-Volume|Clear-Disk|Remove-Partition)\b/i, WIPE('Wipes a whole disk', 'Everything on it is gone, and a wrong number hits the wrong disk.', 'Ask for a yes first, and check that the target is the one you mean.')],
  ['pipe-shell', /\b(?:iex|Invoke-Expression)\b[^\n]*\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b|\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b[^\n]*\|\s*(?:iex|Invoke-Expression)\b/i, rule('security', 'high', 'Runs a script straight from the internet', 'Whatever the other side sends today is run on this computer.', 'Download it, read it, then run it.')],
  ['eval', /\b(?:Invoke-Expression|iex)\s+[^\n]*\$/i, rule('security', 'high', 'Runs text as a command', 'If any part of the text comes from outside, it can be any command.', 'Call the command directly: & $program $arguments.')],
  ['policy', /\bSet-ExecutionPolicy\b[^\n]*\b(?:Unrestricted|Bypass)\b/i, rule('security', 'medium', 'Switches off a protection of Windows', 'Every script may run from then on, not only this one.', 'Use -Scope Process with RemoteSigned.')],
  ['plain-password', /ConvertTo-SecureString\b[^\n]*-AsPlainText/i, rule('security', 'high', 'Password in the script', 'Everybody who can read the file has it.', 'Ask with Get-Credential, or read it from a vault.')],
  ['quiet', /-ErrorAction\s+(?:SilentlyContinue|Ignore)|\$ErrorActionPreference\s*=\s*["']SilentlyContinue/i, rule('practice', 'low', 'Errors are hidden', 'If something goes wrong, nobody will know, and the next line runs anyway.', 'Use Stop, and handle the error with try and catch.')],
];
const BATCH: Rule[] = [
  ['wipe-root', /\b(?:del|erase)\b(?=[^\n]*\/s)[^\n]*(?:[A-Z]:\\(?:\*|\s|$)|%(?:USERPROFILE|SystemDrive)%\\?(?:\*|\s|"|$))|\b(?:rd|rmdir)\b(?=[^\n]*\/s)[^\n]*(?:[A-Z]:\\(?:\s|"|$)|%(?:USERPROFILE|SystemDrive)%\\?(?:\s|"|$))/i, WIPE('Deletes everything', 'This removes a whole drive or your whole user folder.', 'Name the exact folder to delete.')],
  ['wipe-disk', /^\s*@?format\s+[A-Z]:|\bdiskpart\b/i, WIPE('Wipes a whole disk', 'Everything on it is gone.', 'Ask for a yes first.')],
  ['wipe-variable', /\b(?:rd|rmdir|del|erase)\b(?=[^\n]*\/s)[^\n]*%\w+%/i, rule('runtime', 'high', 'Deletes a folder named by a variable', 'If the variable is empty, the command hits another folder than you meant.', 'Check it first: if not defined NAME exit /b 1.'), /%(?:USERPROFILE|SystemDrive)%\\?(?:\*|\s|"|$)/i],
];

const comment = (kind: string) => (kind === 'batch' ? /^\s*(?:rem\b|::)/i : /^\s*#/);
export const shellKind = (fileName: string) => (/\.psm?1$/i.test(fileName) ? 'powershell' : /\.(?:bat|cmd)$/i.test(fileName) ? 'batch' : 'bash');

export function checkShell(fileName: string, code: string): Hit[] {
  const kind = shellKind(fileName);
  const hits: Hit[] = [];
  const lines = code.split('\n');
  const add = (id: string, about: RuleInfo, i: number, issue = about.title) => { if (!hits.some((h) => h.line === i + 1 && h.rule === id)) hits.push({ ...about, rule: id, tool: 'CodeVerity', line: i + 1, issue }); };
  const live = lines.map((l) => (comment(kind).test(l) ? '' : l));
  for (const [i, l] of live.entries()) for (const [id, test, about, unless] of kind === 'bash' ? BASH : kind === 'powershell' ? POWERSHELL : BATCH) if (test.test(l) && !unless?.test(l)) add(id, about, i);

  // Deleting something a variable names. Fine if the script makes sure that it is not empty.
  const sure = (name: string, before: number) => {
    const above = live.slice(0, before).join('\n');
    return kind === 'bash'
      ? new RegExp(`\\$\\{${name}:\\?|-[zn]\\s+"?\\$\\{?${name}\\b|\\b${name}=(?:["']?[/\\w.]|\\$\\(mktemp)`).test(`${above}\n${live[before]}`) || /^\s*set\s+-\w*u/m.test(above)
      : new RegExp(`IsNullOr(?:Empty|WhiteSpace)\\(\\s*\\$${name}|if\\s*\\(\\s*(?:-not\\s+|!)?\\s*\\$${name}|Test-Path\\s+(?:-\\w+\\s+)?["']?\\$${name}|\\$${name}\\s*=\\s*["'][\\w.:\\\\]|Mandatory`, 'i').test(above);
  };
  const DELETES = kind === 'bash' ? /\brm\s+(?:-\S+\s+)*-\w*[rR]/ : /\bRemove-Item\b(?=[^\n]*-Recurse)/i;
  if (kind !== 'batch') for (const [i, l] of live.entries()) {
    const name = DELETES.test(l) && VARIABLE.exec(l.slice(l.search(DELETES)))?.[0].replace(/^\$\{?/, '');
    if (!name || name === 'HOME' || name === 'env' || sure(name, i)) continue;
    add('wipe-variable', rule('runtime', 'high', 'Deletes a folder named by a variable', 'If the variable is empty, the command hits another folder than you meant, up to the whole disk.', kind === 'bash' ? `Write "\${${name}:?}", so that the script stops when it is empty.` : `Stop first if $${name} is empty.`), i, `Deletes \`$${name}\` without checking that it holds something`);
  }
  if (kind === 'powershell') return hits;
  if (kind === 'batch') return hits;

  const strict = live.findIndex((l) => /^\s*set\s+-\w*e|^\s*set\s+-o\s+errexit/.test(l)) >= 0;
  for (const [i, l] of live.entries()) {
    // cd can fail, and then the next command works in the wrong folder.
    if (/^\s*cd\s+[^;&|]+$/.test(l) && !strict && live.slice(i + 1, i + 6).some((n) => /\b(?:rm|mv|git|tar|find)\b/.test(n))) add('cd', rule('runtime', 'medium', 'Goes on when cd fails', 'The next commands then work in the wrong folder.', 'Write cd folder || exit 1.'), i);
    for (const m of l.matchAll(/(?:^|[;&|]|\b(?:then|do|else)\b)\s*(?:sudo\s+)?(?:rm|cp|mv|cat|mkdir|chmod|chown|touch)\s+[^;&|\n]*/g)) {
      const bare = /(?<![\w"'=/:{(])\$\{?([a-zA-Z_]\w*)\}?/.exec(m[0].replace(/"[^"]*"|'[^']*'/g, (q) => ' '.repeat(q.length)));
      if (bare) add('quotes', rule('runtime', 'medium', 'Variable without quotes', 'A value with a space or a * falls apart into several file names.', `Write "$${bare[1]}".`), i, `\`$${bare[1]}\` is used without quotes`);
    }
    if (/\[\s+[^\]]*\$\w+\s*(?:==|=|!=|-eq|-ne|-gt|-lt)/.test(l) && !/\[\[/.test(l) && /\[\s+\$/.test(l)) add('test-quotes', rule('runtime', 'medium', 'Comparison without quotes', 'If the variable is empty, the line is a syntax error.', 'Put the variable in quotes, or use [[ ]].'), i);
  }
  const commands = live.filter((l) => l.trim()).length;
  if (!/^#!/.test(lines[0] ?? '') && commands > 2) add('shebang', rule('practice', 'low', 'Does not say which shell it is for', 'Another shell may run it and stumble.', 'Start the file with #!/usr/bin/env bash.'), 0);
  if (!strict && commands > 4) add('strict', rule('practice', 'low', 'Goes on after an error', 'When one command fails, the next ones run anyway.', 'Write set -euo pipefail near the top.'), Math.max(0, live.findIndex((l) => l.trim())));
  return hits;
}
