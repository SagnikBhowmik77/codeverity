import type { Metadata } from 'next';
import Link from '@/components/Link';
import { PublicShell } from '@/components/PublicShell';
import { CopyButton } from '@/components/review/shared';
import { API_URL } from '@/lib/shared';

export const metadata: Metadata = { title: 'For developers', description: 'The CodeVerity API, command line, Git hook, editor extension and web hooks.' };

const Code = ({ children: text }: { children: string }) => <div className="relative"><pre tabIndex={0} className="min-h-[3.75rem] overflow-x-auto rounded-lg border border-line bg-page p-3 pr-28 font-mono text-sm">{text}</pre><div className="absolute right-2 top-2"><CopyButton text={text} /></div></div>;
const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="panel flex min-w-0 flex-col gap-3"><h2 className="text-lg font-semibold">{title}</h2>{children}</section>;

const FIELDS = [
  ['files', 'A list of { fileName, content }. At most 60 files, 200 KB each and 2 MB together.'],
  ['projectName or projectId', 'A new project, or one you already have.'],
  ['previousId', 'The version this one is meant to fix. Then the answer also says what is fixed, open and new.'],
  ['ai', 'false keeps the code away from the AI. Only the automatic checks run.'],
  ['private', 'true deletes the code right after the automatic checks.'],
];

export default function DevelopersPage() {
  const start = `curl ${API_URL}/api/v1/reviews \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"projectName":"demo","files":[{"fileName":"a.py","content":"print(eval(input()))"}]}'`;
  const verify = `import { createHmac, timingSafeEqual } from 'node:crypto';

// body: the raw text of the request. key: the signing key you were shown once.
function isFromCodeVerity(body, header, key) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const mine = createHmac('sha256', key).update(\`\${t}.\${body}\`).digest('hex');
  return v1?.length === mine.length && timingSafeEqual(Buffer.from(v1), Buffer.from(mine));
}`;
  return (
    <PublicShell>
      <div><h1 className="text-5xl font-bold">For developers</h1><p className="mt-3 max-w-[75ch] text-lg text-muted">Check code from a terminal, before each commit, in your editor, or from your own program. All of them need a key, which you make under <Link href="/settings?tab=connections" className="link">Settings, Connections</Link>.</p></div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Part title="Start a review">
          <Code>{start}</Code>
          <p>The answer is <code className="font-mono text-sm">{'{ "id": "…" }'}</code>. The checks take a few seconds, and the AI part up to a few minutes.</p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[13rem_1fr]">{FIELDS.map(([k, v]) => <div key={k} className="contents"><dt className="font-mono font-medium">{k}</dt><dd className="text-muted">{v}</dd></div>)}</dl>
        </Part>
        <Part title="Read the result">
          <Code>{`curl ${API_URL}/api/v1/reviews/REVIEW_ID \\
  -H "Authorization: Bearer YOUR_KEY"`}</Code>
          <p>Ask every few seconds until <code className="font-mono text-sm">review.status</code> is <code className="font-mono text-sm">done</code>. The score is in <code className="font-mono text-sm">review.score</code> and the problems in <code className="font-mono text-sm">review.findings</code>. The AI part has its own <code className="font-mono text-sm">review.ai.status</code>.</p>
          <Code>{`curl ${API_URL}/api/v1/reviews -H "Authorization: Bearer YOUR_KEY"`}</Code>
          <p>This lists your newest reviews. Errors always look like <code className="font-mono text-sm">{'{ "error": { "code", "message" } }'}</code>. A key can do nothing else: it cannot delete, share or change settings.</p>
        </Part>
        <Part title="Command line and Git hook">
          <p>In the folder <code className="font-mono text-sm">tools/cli</code> of the project. It needs Node 20 or newer and nothing else.</p>
          <Code>{`node codeverity.mjs login
node codeverity.mjs check src
node codeverity.mjs hook install`}</Code>
          <p>The last line checks what you are about to commit, and stops the commit if it finds something serious. The hook never uses the AI, and the code is deleted right after the checks.</p>
        </Part>
        <Part title="VS Code">
          <p>In the folder <code className="font-mono text-sm">tools/vscode</code>. Problems appear as underlined lines, and fixes that were tested can be applied with the light bulb.</p>
          <Code>{`code --install-extension codeverity.vsix`}</Code>
          <p>Then open the command menu in VS Code and choose “CodeVerity: Sign in with a key”.</p>
        </Part>
        <Part title="Web hooks">
          <p>Add the address of your server under Settings, Connections. When a review is done, it gets a POST with <code className="font-mono text-sm">{'{ event, review }'}</code>. The header <code className="font-mono text-sm">x-codeverity-signature</code> proves where it comes from:</p>
          <Code>{verify}</Code>
        </Part>
        <Part title="Limits">
          <p>A key counts towards the same daily limits as your account. <Link href="/plans" className="link">See the plans</Link>. When a limit is reached, the answer has the status 429.</p>
          <p className="text-muted">Treat a key like a password: keep it out of your code and out of Git. If one gets out, remove it in the settings. It stops working at once.</p>
        </Part>
      </div>
    </PublicShell>
  );
}
