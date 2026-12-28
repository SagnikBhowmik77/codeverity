'use client';

// The last resort: the frame around every page broke, so this brings its own styles.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeContent: 'center', justifyItems: 'start', gap: 16, padding: 24, background: '#17171a', color: '#f4f3ef', font: '18px/1.5 system-ui, sans-serif' }}>
        <title>CodeVerity fell over</title>
        <svg viewBox="0 0 32 32" width="72" height="72" aria-hidden="true"><path d="M8 2h16l7 28H1Z" fill="#ffd02e" /><path d="M16 9v11m0 3v3" stroke="#17171a" strokeWidth="3.6" /></svg>
        <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.1 }}>CodeVerity fell over</h1>
        <p style={{ margin: 0, maxWidth: '44ch' }}>The mistake is ours, not yours. Reviews you already saved are not touched.</p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: '0 18px', border: 0, borderRadius: 4, background: '#ffd02e', color: '#17171a', font: 'inherit', fontWeight: 700, cursor: 'pointer' }}>Try again</button>
      </body>
    </html>
  );
}
