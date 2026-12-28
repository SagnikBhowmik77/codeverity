import type { Metadata } from 'next';
import { TentArt, Scale, Sheet } from '@/components/art';
import { Clip } from '@/components/Clip';
import { BeforeAfter, Demo } from '@/components/landing/Demo';
import { Previews } from '@/components/landing/Previews';
import { Story } from '@/components/landing/Story';
import Link from '@/components/Link';
import { Next, PublicFooter, PublicHeader } from '@/components/PublicShell';

export const metadata: Metadata = { title: 'CodeVerity: every bug comes with proof', description: 'Code review that marks the line, quotes it, and shows you how to fix it yourself next time. For students, teachers and developers.' };

const PAD = 'px-5 sm:px-10 2xl:px-16';
const PEOPLE = [
  ['students', 'Students', 'Check your work before you hand it in, find out why it was wrong, and get ready for the viva. Hints come first and answers only when you ask.', 'Start with your own code'],
  ['teachers', 'Teachers', 'Set an assignment, mark a whole class against your own criteria, and see which idea most of them have not understood yet.', 'Open a classroom'],
  ['developers', 'Developers', 'Review pull requests from GitHub, GitLab or Bitbucket, keep team rules in one place, and call it from your editor or your build.', 'Review a pull request'],
] as const;

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col">
      <div className="on-field bg-field text-field-ink">
        <PublicHeader />
          <section className={`relative grid grid-cols-[minmax(0,1fr)] items-center gap-x-14 gap-y-10 pb-14 pt-6 sm:pt-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] xl:pb-20 ${PAD}`}>
            <div>
              <h1 className="max-w-[9ch] text-6xl font-bold sm:text-7xl 2xl:text-8xl">Every bug comes with proof.</h1>
              <p className="mt-6 max-w-[38ch] text-lg sm:text-xl sm:leading-normal" style={{ fontFamily: 'var(--font-body)' }}>CodeVerity marks the line, quotes it, and shows you how to fix it yourself next time.</p>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2"><Link href="/signup" className="btn-primary min-h-14 px-7 text-lg">Check my code</Link><Link href="/accuracy" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 hover:decoration-2">How often is it right?</Link></div>
            </div>
            <div id="demo" className="min-w-0 scroll-mt-6"><Demo /><p className="mt-3 text-sm opacity-80">Real reviews of three small files, recorded and replayed here.</p></div>
          </section>
          <div aria-hidden="true" className="h-4 bg-[conic-gradient(#17171a_90deg,#fff_0_180deg,#17171a_0_270deg,#fff_0)] bg-[length:4rem_1rem]" />
      </div>

      <section aria-labelledby="story" className={`bg-page py-16 lg:py-24 ${PAD}`}>
        <Story><h2 id="story" className="max-w-[14ch] text-4xl font-bold sm:text-6xl lg:pt-16">One quiet bug, from start to finish</h2></Story>
      </section>

      <section aria-labelledby="slide" className={`grid grid-cols-[minmax(0,1fr)] items-center gap-x-16 gap-y-10 bg-sunken py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:py-24 ${PAD}`}>
        <div><h2 id="slide" className="text-4xl font-bold sm:text-6xl">Drag the handle</h2><p className="mt-5 max-w-[42ch] text-lg text-muted">The same file, before and after its five findings were fixed. The scores are the ones CodeVerity gave.</p></div>
        <BeforeAfter />
      </section>

      <section aria-labelledby="try" className={`bg-page py-16 lg:py-24 ${PAD}`}>
        <h2 id="try" className="max-w-[20ch] text-4xl font-bold sm:text-6xl">Try some of it right here</h2>
        <div className="mt-10"><Previews /></div>
      </section>

      <section aria-labelledby="who" className={`bg-panel py-16 lg:py-24 ${PAD}`}>
        <h2 id="who" className="text-4xl font-bold sm:text-6xl">Who it is for</h2>
        <div className="mt-6">
          {PEOPLE.map(([id, name, text, go]) => (
            <div key={id} id={id} className="grid items-baseline gap-x-10 gap-y-2 border-t-2 border-ink py-8 md:grid-cols-[14rem_minmax(0,1fr)_14rem]">
              <h3 className="text-3xl font-bold">{name}</h3><p className="max-w-[60ch] text-lg text-muted">{text}</p><Next href="/signup">{go}</Next>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="start" className="relative overflow-hidden bg-field text-field-ink">
        <div className={`relative z-10 grid grid-cols-[minmax(0,1fr)] items-center gap-10 py-16 lg:grid-cols-2 lg:py-20 ${PAD}`}>
          <div>
            <h2 id="start" className="max-w-[12ch] text-5xl font-bold sm:text-7xl">What is hiding in yours?</h2>
            <p className="mt-5 max-w-[40ch] text-lg">Paste a file, upload a ZIP or give the address of a pull request. It is free.</p>
            <Link href="/signup" className="btn-primary mt-8 min-h-14 px-7 text-lg">Check my code</Link>
          </div>
          <div className="aspect-[16/10] w-full max-w-3xl justify-self-end overflow-hidden">
            <Clip name="closing">
              <svg viewBox="0 0 640 400" className="size-full" aria-hidden="true"><Sheet x={40} y={60} turn={-6} size={1.5} lit={[2, 5]} /><TentArt x={392} y={70} n={1} size={1.35} /><TentArt x={512} y={214} n={2} size={1.1} /><TentArt x={330} y={250} n={3} size={0.95} /><Scale x={30} y={366} turn={-6} wide={11} /></svg>
            </Clip>
          </div>
        </div>
      </section>
      <PublicFooter />
    </main>
  );
}
