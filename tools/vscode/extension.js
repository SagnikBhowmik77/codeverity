// CodeVerity in VS Code: findings as underlined lines, tested fixes behind the light bulb.
const vscode = require('vscode');
const { basename } = require('node:path');

const KEY = 'codeverity.key';
const LANGUAGES = ['javascript', 'javascriptreact', 'typescript', 'typescriptreact', 'python', 'java', 'cpp', 'go', 'rust', 'csharp', 'php', 'kotlin', 'swift', 'sql', 'html', 'css', 'dockerfile', 'json', 'yaml', 'toml', 'xml'];
const LEVEL = { critical: 0, high: 0, medium: 1, low: 2, info: 3 }; // vscode.DiagnosticSeverity

class Stop extends Error {}

function server() {
  let url;
  try { url = new URL(vscode.workspace.getConfiguration('codeverity').get('server')); } catch { throw new Stop('The address of the CodeVerity server in the settings is not valid.'); }
  // The key must not travel in the open.
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Stop('The address of the CodeVerity server must start with https://');
  return url.origin;
}

async function api(key, path, body) {
  const url = server();
  let res;
  try {
    res = await fetch(`${url}/api/v1/reviews${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(60_000) });
  } catch { throw new Stop(`The CodeVerity server at ${url} could not be reached.`); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Stop(data?.error?.message ?? `The CodeVerity server answered ${res.status}.`);
  return data;
}

// Where the finding is. The quoted line is looked up near the line number, so it still fits when the
// file was changed while the check was running. Without a match, there is no underline.
function rangeOf(document, finding) {
  const wanted = (finding.evidence || '').split('\n')[0].trim();
  const at = (finding.line ?? 1) - 1;
  if (!wanted) return at < document.lineCount ? document.lineAt(Math.max(0, at)).range : null;
  for (let d = 0; d < document.lineCount; d += 1) {
    for (const n of d ? [at - d, at + d] : [at]) {
      if (n < 0 || n >= document.lineCount) continue;
      const line = document.lineAt(n);
      if (line.text.includes(wanted)) return new vscode.Range(n, line.firstNonWhitespaceCharacterIndex, n, line.range.end.character);
    }
  }
  return null;
}

// The changes of a tested fix, or null if it no longer fits exactly one place.
function editsOf(document, fix) {
  const text = document.getText();
  const crlf = document.eol === vscode.EndOfLine.CRLF;
  const edits = [];
  for (const e of fix.edits) {
    const [find, replace] = [e.find, e.replace].map((s) => (crlf ? s.replace(/\r?\n/g, '\r\n') : s));
    const at = text.indexOf(find);
    if (at < 0 || text.indexOf(find, at + 1) >= 0) return null;
    edits.push(vscode.TextEdit.replace(new vscode.Range(document.positionAt(at), document.positionAt(at + find.length)), replace));
  }
  return edits;
}

function activate(context) {
  const problems = vscode.languages.createDiagnosticCollection('codeverity');
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
  const fixes = new WeakMap(); // diagnostic -> tested fix
  status.command = 'codeverity.check';

  async function signIn() {
    const key = await vscode.window.showInputBox({ title: 'CodeVerity key', prompt: 'Make one in CodeVerity under Settings, Connections', password: true, ignoreFocusOut: true });
    if (!key) return null;
    await api(key.trim(), '');
    await context.secrets.store(KEY, key.trim());
    vscode.window.showInformationMessage('Signed in to CodeVerity.');
    return key.trim();
  }

  async function check(document, useAi) {
    if (!document) throw new Stop('Open a file first.');
    const key = (await context.secrets.get(KEY)) || process.env.CODEVERITY_KEY || (await signIn());
    if (!key) return;
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const fileName = vscode.workspace.asRelativePath(document.uri, false).replaceAll('\\', '/');
    const keepPrivate = !useAi && vscode.workspace.getConfiguration('codeverity').get('private');
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'CodeVerity is checking' }, async () => {
      const { id } = await api(key, '', {
        projectName: (folder?.name ?? 'VS Code').slice(0, 120), ai: useAi, private: keepPrivate,
        files: [{ fileName: folder ? fileName : basename(document.fileName), content: document.getText() }],
      });
      const until = Date.now() + (useAi ? 10 : 3) * 60_000;
      let review;
      do {
        if (Date.now() > until) throw new Stop('The check takes too long. Look at it later in CodeVerity.');
        await new Promise((r) => setTimeout(r, 1500));
        ({ review } = await api(key, `/${id}`));
      } while (['queued', 'running'].includes(review.status) || ['waiting', 'running'].includes(review.ai?.status));
      if (review.status === 'failed') throw new Stop('The check failed on the server.');
      let unplaced = 0;
      const shown = [];
      for (const f of review.findings) {
        if (f.dismissed) continue;
        const range = rangeOf(document, f);
        if (!range) { unplaced += 1; continue; }
        const d = new vscode.Diagnostic(range, `${f.issue}\n${f.suggestedFix || f.explanation}`, LEVEL[f.severity] ?? 2);
        d.source = f.source === 'ai' ? 'CodeVerity, AI' : 'CodeVerity';
        if (f.fix?.status === 'checked') fixes.set(d, f.fix);
        shown.push(d);
      }
      problems.set(document.uri, shown);
      status.text = `$(check) CodeVerity ${review.score}`;
      status.tooltip = `${shown.length} findings in ${basename(document.fileName)}${unplaced ? `, and ${unplaced} on lines that changed since` : ''}. Click to check again.`;
      status.show();
      if (review.ai?.status === 'failed') vscode.window.showWarningMessage('The AI could not look at it this time. You see the automatic checks alone.');
    });
  }

  const run = (work) => async () => {
    try { await work(); } catch (err) { vscode.window.showErrorMessage(err instanceof Stop ? err.message : `CodeVerity: ${err.message}`); }
  };
  const open = () => vscode.window.activeTextEditor?.document;
  context.subscriptions.push(
    problems, status,
    vscode.commands.registerCommand('codeverity.signIn', run(signIn)),
    vscode.commands.registerCommand('codeverity.signOut', run(async () => { await context.secrets.delete(KEY); problems.clear(); status.hide(); })),
    vscode.commands.registerCommand('codeverity.check', run(() => check(open(), false))),
    vscode.commands.registerCommand('codeverity.checkWithAi', run(() => check(open(), true))),
    vscode.commands.registerCommand('codeverity.clear', () => problems.clear()),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (vscode.workspace.getConfiguration('codeverity').get('onSave') && LANGUAGES.includes(document.languageId) && document.uri.scheme === 'file') void run(() => check(document, false))();
    }),
    vscode.workspace.onDidCloseTextDocument((document) => problems.delete(document.uri)),
    vscode.languages.registerCodeActionsProvider(LANGUAGES, {
      provideCodeActions(document, _range, { diagnostics }) {
        return diagnostics.flatMap((d) => {
          const fix = fixes.get(d) ?? fixes.get((problems.get(document.uri) ?? []).find((p) => p.message === d.message && p.range.isEqual(d.range)));
          const edits = fix && editsOf(document, fix);
          if (!edits) return [];
          const action = new vscode.CodeAction('Apply the fix CodeVerity tested', vscode.CodeActionKind.QuickFix);
          action.edit = new vscode.WorkspaceEdit();
          action.edit.set(document.uri, edits);
          action.diagnostics = [d];
          return [action];
        });
      },
    }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  );
  return { check, problems }; // for the test
}

module.exports = { activate, deactivate() {} };
