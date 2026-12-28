// Looks up the packages a project uses: do they exist, are they safe, old, or under a licence that
// asks for something back? Only names and versions leave this server, never code. The answers come
// from the npm and PyPI registries and from OSV, Google's open list of known vulnerabilities.
import type { CodeFile } from './reviews.ts';

type Kind = 'npm' | 'PyPI';
export type Wanted = { kind: Kind; name: string; version: string | null; fileName: string; line: number; declared: boolean };
export type PackageReport = Wanted & {
  exists: boolean | null; // null: the registry could not be asked
  latest: string | null;
  licence: string | null;
  // behind: how many big versions. added: when the package first appeared.
  behind: number | null; added: string | null; note: string;
  vulnerabilities: { id: string; summary: string; severity: string; fixedIn: string | null }[] | null;
  looksLike: string | null; // a popular package with nearly this name
  licenceWarning: string;
};

const NODE = new Set('assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl sqlite stream string_decoder sys test timers tls tty url util v8 vm wasi worker_threads zlib'.split(' '));
const PYTHON = new Set('__future__ abc argparse array ast asyncio atexit base64 bisect builtins bz2 calendar cmath cmd code codecs collections colorsys concurrent configparser contextlib contextvars copy copyreg csv ctypes curses dataclasses datetime dbm decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap modulefinder msvcrt multiprocessing netrc numbers operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posix pprint profile pstats pty pwd py_compile pyclbr pydoc queue quopri random re readline reprlib resource runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tabnanny tarfile tempfile termios test textwrap threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'.split(' '));
// Imported under another name than they are installed with.
const INSTALLED_AS: Record<string, string> = { cv2: 'opencv-python', PIL: 'Pillow', sklearn: 'scikit-learn', yaml: 'PyYAML', bs4: 'beautifulsoup4', dotenv: 'python-dotenv', dateutil: 'python-dateutil', jwt: 'PyJWT', serial: 'pyserial', Crypto: 'pycryptodome', MySQLdb: 'mysqlclient', psycopg2: 'psycopg2', docx: 'python-docx', pptx: 'python-pptx', telegram: 'python-telegram-bot', discord: 'discord.py', skimage: 'scikit-image', git: 'GitPython', attr: 'attrs', magic: 'python-magic', google: '', mpl_toolkits: 'matplotlib', pkg_resources: 'setuptools', OpenSSL: 'pyOpenSSL', win32api: 'pywin32', win32com: 'pywin32', fitz: 'PyMuPDF', usb: 'pyusb', zmq: 'pyzmq', rest_framework: 'djangorestframework', corsheaders: 'django-cors-headers', flask_cors: 'Flask-Cors', flask_sqlalchemy: 'Flask-SQLAlchemy', flask_login: 'Flask-Login', jose: 'python-jose', slugify: 'python-slugify' };
const POPULAR: Record<Kind, string[]> = {
  npm: 'react react-dom next express lodash axios chalk commander moment dayjs typescript vite webpack eslint prettier jest mocha vue angular svelte redux mongoose mongodb mysql mysql2 pg sequelize prisma dotenv cors helmet bcrypt bcryptjs jsonwebtoken uuid zod yup formik tailwindcss socket.io passport nodemailer body-parser cookie-parser multer sharp puppeteer playwright cheerio node-fetch request async underscore jquery bootstrap three d3 chart.js framer-motion styled-components nodemon concurrently cross-env rimraf glob yargs inquirer debug colors semver ws graphql'.split(' '),
  PyPI: 'requests numpy pandas scipy matplotlib seaborn flask django fastapi uvicorn pydantic sqlalchemy pytest black ruff mypy pillow scikit-learn tensorflow torch keras opencv-python beautifulsoup4 lxml selenium scrapy celery redis boto3 psycopg2 pymongo pymysql cryptography pyjwt python-dotenv pyyaml jinja2 click rich tqdm httpx aiohttp urllib3 certifi setuptools wheel openai transformers nltk spacy plotly streamlit gradio colorama'.split(' '),
};
const canonical = (kind: Kind, name: string) => (kind === 'PyPI' ? name.toLowerCase().replace(/[-_.]+/g, '-') : name.toLowerCase());
const VALID: Record<Kind, RegExp> = { npm: /^(@[a-z0-9][\w.-]{0,100}\/)?[a-z0-9][\w.-]{0,150}$/i, PyPI: /^[a-z0-9]([\w.-]{0,100}[a-z0-9])?$/i };

// One letter more, less, other or swapped.
function near(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

export function packagesOf(files: CodeFile[]): Wanted[] {
  const found = new Map<string, Wanted>();
  const own = new Set(files.flatMap((f) => { const parts = f.fileName.replace(/\.\w+$/, '').split('/'); return parts; }));
  const add = (w: Wanted) => {
    if (!w.name || !VALID[w.kind].test(w.name)) return;
    const key = `${w.kind} ${canonical(w.kind, w.name)}`;
    const old = found.get(key);
    if (!old || (!old.declared && w.declared)) found.set(key, w);
  };
  for (const f of files) {
    const lines = f.content.split('\n');
    const base = f.fileName.split('/').pop()!.toLowerCase();
    if (base === 'package.json') {
      try {
        const data = JSON.parse(f.content) as Record<string, Record<string, string>>;
        for (const list of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) for (const [name, range] of Object.entries(data[list] ?? {})) {
          if (/^(file|link|workspace|git|http|github):|\//.test(String(range))) continue;
          add({ kind: 'npm', name, version: /(\d+\.\d+\.\d+[\w.-]*)/.exec(String(range))?.[1] ?? null, fileName: f.fileName, line: lines.findIndex((l) => l.includes(`"${name}"`)) + 1, declared: true });
        }
      } catch { /* the settings check reports it */ }
    } else if (/^requirements[\w-]*\.txt$/.test(base)) lines.forEach((l, i) => {
      const m = /^\s*([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*(?:[=~<>!]=?=?\s*([\d][\w.]*))?/.exec(l);
      if (m && !l.trim().startsWith('#') && !l.trim().startsWith('-')) add({ kind: 'PyPI', name: m[1], version: m[2] ?? null, fileName: f.fileName, line: i + 1, declared: true });
    });
    else if (f.language === 'javascript' || f.language === 'typescript') lines.forEach((l, i) => {
      for (const m of l.matchAll(/(?:\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)["']([^"'./#~][^"']*)["']/g)) {
        const name = m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0];
        if (!m[1].startsWith('node:') && !NODE.has(name) && !/^(@\/|https?:|virtual:)/.test(m[1])) add({ kind: 'npm', name, version: null, fileName: f.fileName, line: i + 1, declared: false });
      }
    });
    else if (f.language === 'python') lines.forEach((l, i) => {
      const m = /^\s*(?:from\s+([A-Za-z_]\w*)[\w.]*\s+import|import\s+([\w., ]+))/.exec(l);
      for (const n of (m?.[1] ?? m?.[2] ?? '').split(',')) {
        const name = n.trim().split(/[.\s]/)[0];
        if (name && !PYTHON.has(name) && !own.has(name)) add({ kind: 'PyPI', name: INSTALLED_AS[name] ?? name, version: null, fileName: f.fileName, line: i + 1, declared: false });
      }
    });
  }
  return [...found.values()];
}

const COPYLEFT = /\b(AGPL|GPL|SSPL|EUPL|OSL|CC-BY-SA|CC-BY-NC)/i;
function licenceWarning(licence: string | null, own: string): string {
  if (!licence) return 'It does not say under which licence it is, so you may not have the right to use it.';
  if (/^(UNLICENSED|SEE LICENSE|proprietary)/i.test(licence)) return 'It is not open source. Read its terms before you use it.';
  if (/NC/.test(licence) && /CC-BY/.test(licence)) return 'It may not be used to earn money.';
  if (/LGPL|MPL/i.test(licence)) return '';
  if (COPYLEFT.test(licence) && !COPYLEFT.test(own)) return `${licence} asks you to give away your own code under the same licence when you share your program${/AGPL|SSPL/i.test(licence) ? ', or let people use it over the internet' : ''}.${own ? ` Your project says ${own}.` : ''}`;
  return '';
}

const DAY = 86_400_000;
const MAX_ASKED = 60;
type Found = Pick<PackageReport, 'exists' | 'latest' | 'licence' | 'added' | 'note'>;
export type PackageCheck = (files: CodeFile[]) => Promise<{ packages: PackageReport[]; more: number; ownLicence: string; offline: boolean }>;

export function createPackageCheck({ fetch: get = fetch, now = Date.now }: { fetch?: typeof fetch; now?: () => number } = {}): PackageCheck {
  const known = new Map<string, { at: number; found: Found }>();
  const json = async (url: string, init?: RequestInit) => {
    const res = await get(url, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'codeverity' }, signal: AbortSignal.timeout(12_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(String(res.status));
    return await res.json() as any;
  };

  async function lookUp(kind: Kind, name: string): Promise<Found> {
    const key = `${kind} ${canonical(kind, name)}`;
    const old = known.get(key);
    if (old && now() - old.at < DAY) return old.found;
    let found: Found = { exists: false, latest: null, licence: null, added: null, note: '' };
    if (kind === 'npm') {
      const d = await json(`https://registry.npmjs.org/${name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name)}`);
      const latest = d?.['dist-tags']?.latest as string | undefined;
      const v = latest && d.versions?.[latest];
      if (d) found = { exists: Boolean(latest), latest: latest ?? null, licence: typeof (v?.license ?? d.license) === 'string' ? v?.license ?? d.license : v?.license?.type ?? null, added: d.time?.created ?? null, note: typeof v?.deprecated === 'string' ? `Its makers gave it up: ${v.deprecated.slice(0, 200)}` : '' };
    } else {
      const d = await json(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
      const licence = d && (d.info.license_expression || d.info.classifiers?.find((c: string) => c.startsWith('License ::'))?.split(' :: ').pop() || d.info.license);
      const dates = d && Object.values(d.releases as Record<string, { upload_time_iso_8601: string }[]>).flat().map((r) => r.upload_time_iso_8601).sort();
      if (d) found = { exists: true, latest: d.info.version, licence: licence ? String(licence).split('\n')[0].slice(0, 80) : null, added: dates[0] ?? null, note: d.info.yanked ? 'Its makers took this version back.' : '' };
    }
    if (known.size > 5000) known.clear();
    known.set(key, { at: now(), found });
    return found;
  }

  async function vulnerabilities(list: Wanted[]): Promise<Map<Wanted, PackageReport['vulnerabilities']>> {
    const answer = new Map<Wanted, PackageReport['vulnerabilities']>();
    const asked = list.filter((w) => w.version);
    if (!asked.length) return answer;
    const { results } = await json('https://api.osv.dev/v1/querybatch', { method: 'POST', body: JSON.stringify({ queries: asked.map((w) => ({ package: { name: w.name, ecosystem: w.kind }, version: w.version })) }) });
    await Promise.all(asked.map(async (w, i) => {
      const ids: string[] = (results?.[i]?.vulns ?? []).map((v: { id: string }) => v.id).filter((id: string) => /^[\w-]{3,60}$/.test(id));
      const details = await Promise.all(ids.slice(0, 5).map((id) => json(`https://api.osv.dev/v1/vulns/${id}`).catch(() => null)));
      answer.set(w, ids.map((id, n) => {
        const d = details[n];
        const events = d?.affected?.filter((a: any) => canonical(w.kind, a.package?.name ?? '') === canonical(w.kind, w.name)).flatMap((a: any) => a.ranges ?? []).flatMap((r: any) => r.events ?? []) ?? [];
        return { id, summary: String(d?.summary ?? d?.details ?? '').slice(0, 240), severity: String(d?.database_specific?.severity ?? '').toLowerCase(), fixedIn: events.map((e: any) => e.fixed).filter(Boolean).at(-1) ?? null };
      }));
    }));
    return answer;
  }

  return async (files) => {
    const all = packagesOf(files).sort((a, b) => Number(b.declared) - Number(a.declared));
    const asked = all.slice(0, MAX_ASKED);
    const own = (() => { try { return String(JSON.parse(files.find((f) => /(^|\/)package\.json$/.test(f.fileName))?.content ?? '{}').license ?? ''); } catch { return ''; } })();
    let offline = false;
    const unsafe = await vulnerabilities(asked).catch(() => { offline = true; return null; });
    const packages: PackageReport[] = [];
    // A few at a time, to be a polite visitor.
    for (let i = 0; i < asked.length; i += 8) packages.push(...await Promise.all(asked.slice(i, i + 8).map(async (w): Promise<PackageReport> => {
      const found = await lookUp(w.kind, w.name).catch((): Found => { offline = true; return { exists: null, latest: null, licence: null, added: null, note: '' }; });
      const major = (v: string | null) => (v ? Number(v.split('.')[0]) : NaN);
      const behind = w.version && found.latest ? Math.max(0, major(found.latest) - major(w.version)) : null;
      const popular = POPULAR[w.kind];
      const mine = canonical(w.kind, w.name);
      return { ...w, ...found, behind: Number.isNaN(behind) ? null : behind, vulnerabilities: w.version ? unsafe && (unsafe.get(w) ?? []) : null, looksLike: popular.includes(mine) ? null : popular.find((p) => near(mine, p)) ?? null, licenceWarning: found.exists ? licenceWarning(found.licence, own) : '' };
    })));
    return { packages, more: all.length - asked.length, ownLicence: own, offline };
  };
}
