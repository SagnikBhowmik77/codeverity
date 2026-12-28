import ts from 'typescript';
import type { SourceFile } from './types.ts';

// names: what the file defines at its top level, so a test can reach functions that are not exported.
// lines: with tracing, the lines that say when they run.
export type Runnable = { fileName: string; code: string; names: string[]; lines?: number[] };

function bound(name: ts.BindingName | undefined, add: (name: string) => void) {
  if (!name) return;
  if (ts.isIdentifier(name)) add(name.text);
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bound(e.name, add);
}

function topLevelNames(source: ts.SourceFile): string[] {
  const names = new Set<string>();
  const add = (n: string) => { names.add(n); };
  for (const s of source.statements) {
    if (ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue;
    if (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) bound(s.name, add);
    else if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) bound(d.name, add);
  }
  return [...names];
}

// Puts a note in front of every statement that tells the runner: this line is next, in this
// function, and these are the variables. Functions with a name also tell when they are called, with
// what, and what they give back. Nothing else about the code changes.
function withTrace(source: ts.SourceFile, content: string): { content: string; lines: number[] } {
  const inserts: { at: number; first: boolean; text: string }[] = [];
  const lines = new Set<number>();
  const silent = (s: ts.Statement) => ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isImportDeclaration(s) || ts.isExportDeclaration(s) || ts.isEmptyStatement(s) || ts.isBlock(s)
    || (ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)) || (ts.canHaveModifiers(s) && Boolean(ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)));
  const note = (s: ts.Statement, where: string, names: string[]) => {
    const line = source.getLineAndCharacterOfPosition(s.getStart(source)).line + 1;
    lines.add(line);
    return `__t(${line},${JSON.stringify(where)},[${[...new Set(names)].slice(-20).map((n) => `[${JSON.stringify(n)},()=>${n}]`).join(',')}]);`;
  };
  const declared = (node: ts.Node | undefined, names: string[]) => {
    if (node && ts.isVariableDeclarationList(node)) for (const d of node.declarations) bound(d.name, (n) => names.push(n));
  };
  const nameOf = (f: ts.SignatureDeclaration): string => {
    if (f.name) return f.name.getText(source);
    const p = f.parent;
    if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) return p.name.getText(source);
    return ts.isConstructorDeclaration(f) ? 'constructor' : '(function)';
  };

  // Calls that wait in between would get mixed up, so only plain functions are followed.
  const followed = (f: ts.SignatureDeclaration) => {
    const { body } = f as ts.FunctionLikeDeclaration;
    return body && !(f as ts.FunctionLikeDeclaration).asteriskToken && !ts.getModifiers(f as ts.FunctionDeclaration)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) && nameOf(f) !== '(function)' ? body : null;
  };
  const line = (n: ts.Node) => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  const given = (list: string[]) => `[${[...new Set(list)].slice(0, 8).map((n) => `[${JSON.stringify(n)},()=>${n}]`).join(',')}]`;

  function visit(node: ts.Node, where: string, names: string[], inside = false): void {
    let scope = names;
    let closing = '';
    if (ts.isFunctionLike(node)) {
      where = nameOf(node as ts.SignatureDeclaration);
      scope = [];
      for (const p of node.parameters) if (p.name.getText(source) !== 'this') bound(p.name as ts.BindingName, (n) => scope.push(n));
      const body = followed(node as ts.SignatureDeclaration);
      inside = Boolean(body);
      if (body) {
        const call = `${line(node)},${JSON.stringify(where)},${given(scope)}`;
        if (ts.isBlock(body)) {
          const first = body.statements.find((s) => !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)));
          // An empty function has nothing to wrap; both notes go in at once, in the right order.
          if (!first) { inserts.push({ at: body.end - 1, first: true, text: `;__t.in(${call});__t.out();` }); return; }
          inserts.push({ at: first.getStart(source), first: false, text: `__t.in(${call});try{` });
          closing = '}finally{__t.out()}';
        } else {
          inserts.push({ at: body.getStart(source), first: false, text: `__t.run(${call},()=>(` });
          closing = '))';
        }
        visitParts();
        inserts.push({ at: ts.isBlock(body) ? body.end - 1 : body.end, first: true, text: closing });
        return;
      }
    } else if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      scope = [...names];
      declared(node.initializer, scope);
    } else if (ts.isCatchClause(node)) {
      scope = [...names];
      bound(node.variableDeclaration?.name, (n) => scope.push(n));
    }
    visitParts();

    function visitParts() {
    if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isCaseOrDefaultClause(node)) {
      scope = [...scope];
      if (ts.isCaseClause(node)) visit(node.expression, where, scope, inside);
      for (const s of node.statements) {
        if (!silent(s)) inserts.push({ at: s.getStart(source), first: false, text: note(s, where, scope) });
        visit(s, where, scope, inside);
        if (ts.isVariableStatement(s)) declared(s.declarationList, scope);
      }
      return;
    }
    // A body without braces gets them, so the note belongs to it.
    const bodies: ts.Statement[] = ts.isIfStatement(node) ? [node.thenStatement, ...(node.elseStatement ? [node.elseStatement] : [])] : ts.isIterationStatement(node, false) ? [node.statement] : [];
    for (const b of bodies) {
      if (ts.isBlock(b) || ts.isEmptyStatement(b)) continue;
      inserts.push({ at: b.getStart(source), first: false, text: `{${note(b, where, scope)}` });
    }
    const result = inside && ts.isReturnStatement(node) ? node.expression : undefined;
    if (result) inserts.push({ at: result.getStart(source), first: false, text: '__t.gives((' });
    ts.forEachChild(node, (c) => visit(c, where, scope, inside));
    if (result) inserts.push({ at: result.end, first: true, text: '))' });
    // Closed last, so what ends at the same place inside comes before.
    for (const b of bodies) if (!ts.isBlock(b) && !ts.isEmptyStatement(b)) inserts.push({ at: b.end, first: true, text: '}' });
    }
  }
  visit(source, '', []);
  // Several notes can stand at one place; the outer one was added first.
  const order = inserts.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at || Number(b.first) - Number(a.first) || a.i - b.i);
  let out = '';
  let at = 0;
  for (const x of order) { out += content.slice(at, x.at) + x.text; at = x.at; }
  return { content: out + content.slice(at), lines: [...lines].sort((a, b) => a - b) };
}

// Only rewrites the text: types go, and import/export becomes require/exports. Nothing is run here.
export function prepare(files: SourceFile[], trace = false): Runnable[] {
  return files.map(({ fileName, content }) => {
    const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.ES2022, true);
    const traced = trace ? withTrace(source, content) : null;
    return {
      fileName,
      names: topLevelNames(source),
      ...(traced && { lines: traced.lines }),
      code: ts.transpileModule(traced?.content ?? content, {
        fileName,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, allowJs: true, esModuleInterop: true, alwaysStrict: false },
      }).outputText,
    };
  });
}
