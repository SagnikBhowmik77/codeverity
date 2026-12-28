const PARTS = /(\/\/.*|#.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(\d+(?:\.\d+)?)\b|\b(abstract|and|as|await|break|case|catch|class|const|continue|def|elif|else|except|export|extends|finally|for|from|function|if|import|in|let|new|not|null|of|or|public|raise|return|static|throw|throws|try|void|while|with|None|True|False|boolean|int|true|false)\b/g;
const TONES = ['', 'text-muted', 'text-good', 'text-warn', 'text-accent'];

// Colours one line of sample code. The real editor is far too heavy for a page that only shows code.
export function CodeText({ children, plain }: { children: string; plain?: boolean }) {
  if (plain) return <span>{children}</span>;
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const m of children.matchAll(PARTS)) {
    if (m.index > at) out.push(children.slice(at, m.index));
    out.push(<span key={m.index} className={TONES[m.slice(1).findIndex(Boolean) + 1]}>{m[0]}</span>);
    at = m.index + m[0].length;
  }
  out.push(children.slice(at));
  return <span>{out}</span>;
}
