// Is this ready for real people? Checks that read the lines and need no AI: what must not go live,
// what a stranger needs to start the project, where personal data goes, and what assumes one country.
import { isProgram } from '../languages.ts';
import type { MaskedSecret } from '../reviews.ts';
import type { SourceFile } from './types.ts';

export type Place = { fileName: string; line: number; code: string };
export type Check = { id: string; title: string; state: 'ok' | 'fix' | 'look' | 'unknown'; text: string; places: Place[]; more: number };

const LISTED = 12;
const TEST_FILE = /(^|\/)(tests?|__tests__|spec|examples?|fixtures)\/|[._-](test|spec)\.\w+$|(^|\/)(test_\w+|conftest)\.py$|Tests?\.(java|cs|kt)$/i;
const code = (f: SourceFile) => isProgram(f.language);
const commented = (l: string) => /^\s*(\/\/|#(?!\[)|\*|\/\*|--|<!--)/.test(l);

function search(files: SourceFile[], test: RegExp, { pick = code, tests = false, comments = false }: { pick?: (f: SourceFile) => boolean; tests?: boolean; comments?: boolean } = {}): Place[] {
  return files.filter((f) => pick(f) && (tests || !TEST_FILE.test(f.fileName))).flatMap((f) => f.content.split('\n').flatMap((l, i) => (l.length < 2000 && (comments || !commented(l)) && test.test(l) ? [{ fileName: f.fileName, line: i + 1, code: l.trim().slice(0, 160) }] : [])));
}
const check = (id: string, title: string, state: Check['state'], text: string, places: Place[] = []): Check => ({ id, title, state, text, places: places.slice(0, LISTED), more: Math.max(0, places.length - LISTED) });
const found = (id: string, title: string, places: Place[], bad: string, good: string, state: 'fix' | 'look' = 'fix') => (places.length ? check(id, title, state, bad, places) : check(id, title, 'ok', good));

// Names of settings the program reads from its surroundings.
const SETTINGS = [/process\.env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[\s*["'`]([A-Z][A-Z0-9_]*)/g, /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g, /os\.environ(?:\.get\(|\[)\s*["']([A-Z][A-Z0-9_]*)/g, /os\.getenv\(\s*["']([A-Z][A-Z0-9_]*)/g, /System\.getenv\(\s*"([A-Z][A-Z0-9_]*)/g, /os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)/g, /env::var\(\s*"([A-Z][A-Z0-9_]*)/g, /getenv\(\s*["']([A-Z][A-Z0-9_]*)/g];
const GIVEN = new Set(['NODE_ENV', 'PORT', 'HOME', 'PATH', 'PWD', 'USER', 'CI', 'DEV', 'PROD', 'MODE', 'SSR', 'BASE_URL', 'TZ']);

function settings(files: SourceFile[]) {
  const used = new Map<string, Place>();
  for (const f of files.filter(code)) f.content.split('\n').forEach((l, i) => { for (const test of SETTINGS) for (const m of l.matchAll(test)) if (!GIVEN.has(m[1]) && !used.has(m[1])) used.set(m[1], { fileName: f.fileName, line: i + 1, code: m[1] }); });
  const written = files.filter((f) => /(^|\/)\.env[\w.-]*$|(^|\/)env[\w.-]*\.example$/i.test(f.fileName) || f.language === 'docs' || /docker-compose|render\.ya?ml|vercel\.json|app\.ya?ml/i.test(f.fileName)).map((f) => f.content).join('\n');
  return { used, missing: [...used.values()].filter((p) => !new RegExp(`\\b${p.code}\\b`).test(written)) };
}

export function launch(files: SourceFile[], secrets: MaskedSecret[]): Check[] {
  const { used, missing } = settings(files);
  const env = files.filter((f) => /(^|\/)\.env(\.(local|production|development))?$/.test(f.fileName));
  const web = files.some((f) => /\b(express|fastify|koa|flask|fastapi|django|spring|gin|laravel|next)\b/i.test(f.content));
  return [
    found('secrets', 'Keys and passwords', secrets.map((s) => ({ fileName: s.fileName, line: s.line, code: s.kind })), 'These were written in the code. Change them, because old versions keep them, and read the new ones from the environment.', 'No keys or passwords were found in the code.'),
    found('env-file', 'Settings files with real values', env.map((f) => ({ fileName: f.fileName, line: 1, code: f.fileName })), 'This file usually holds real keys. Keep it out of the project, and add an .env.example without values.', 'No .env file is part of the project.'),
    found('debug', 'Debug output', search(files, /\bconsole\.(log|debug|dir|table|trace)\s*\(|^\s*print\s*\(|\bvar_dump\s*\(|\bdd\s*\(|\bdebugger\b|\bpdb\.set_trace\b|\bbreakpoint\s*\(\s*\)|System\.out\.print|\bdbg!\s*\(/), 'Remove these, or turn the useful ones into proper log messages. In a program people start by hand, printing can be right.', 'No leftover debug output was found.', 'look'),
    found('debug-mode', 'Debug mode', search(files, /\bdebug\s*[=:]\s*true\b|\bDEBUG\s*=\s*True\b|app\.run\([^)]*debug\s*=\s*True|\bFLASK_DEBUG\s*=\s*1/i, { pick: (f) => code(f) || f.language === 'config' }), 'Debug mode shows strangers your code and settings when something fails. Turn it off for real use.', 'Debug mode is not switched on in the code.'),
    found('test-keys', 'Test keys and sandboxes', search(files, /\b[sprk]k_test_|\brzp_test_|\bsandbox\.(paypal|razorpay|cashfree)|(test|sandbox)[_-]?(key|mode)\s*[=:]\s*["'`]?\w/i, { pick: (f) => code(f) || f.language === 'config' }), 'With these, nobody really pays. Read the key from the environment, so the real one is used when it is live.', 'No test keys were found.'),
    found('localhost', 'Addresses on your own computer', search(files, /["'`/](localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?\b/, { pick: (f) => code(f) || f.language === 'html' }).filter((p) => !/env|getenv|\|\||\?\?/.test(p.code)), 'These addresses exist only on your computer. Read them from the environment.', 'No fixed address of your own computer was found.'),
    used.size === 0 ? check('settings', 'Settings that must be there', 'ok', 'The code reads no settings from the environment.')
      : missing.length ? check('settings', 'Settings that must be there', 'fix', `The code reads ${used.size} settings. These are not named in an .env.example, a README or a deploy file, so whoever starts it will not know about them.`, missing)
        : check('settings', 'Settings that must be there', 'ok', `All ${used.size} settings the code reads are written down.`),
    found('open', 'Doors left open', search(files, /Access-Control-Allow-Origin["'`\s:,=]+\*|cors\(\s*\)|allow_origins\s*=\s*\[\s*["']\*|origin\s*:\s*["'`]\*["'`]|verify\s*=\s*False|rejectUnauthorized\s*:\s*false|csrf_exempt|ALLOWED_HOSTS\s*=\s*\[\s*["']\*/), 'Any website can call this, or a safety check is off. Name who may come in.', 'No switched-off safety checks were found.'),
    found('http', 'Addresses without encryption', search(files, /["'`]http:\/\/(?!localhost|127\.|10\.|192\.168|0\.0\.0\.0|www\.w3\.org|schemas?\.|xml|example\.)/, { pick: (f) => code(f) || f.language === 'html' }), 'What is sent there can be read on the way. Use https.', 'All addresses use https.'),
    found('later', 'Notes to finish later', search(files, /\b(TODO|FIXME|XXX|HACK)\b/, { comments: true }), 'Read each one and decide: does it have to be done before people use this?', 'No TODO or FIXME notes are left.', 'look'),
    found('empty', 'Errors that disappear', search(files, /\bcatch\s*(\([^)]*\))?\s*\{\s*\}|except[^:]*:\s*pass\b/), 'When these fail, nobody will ever know. Log the error at least.', 'No empty catch blocks on one line were found.', 'look'),
    web ? (/\/health|\/healthz|\/status|\/ping/.test(files.map((f) => f.content).join('\n')) ? check('health', 'A way to see that it runs', 'ok', 'There is an address that tells whether the server is alive.') : check('health', 'A way to see that it runs', 'look', 'Hosting services ask an address such as /health to know whether your server is alive. None was found.')) : check('health', 'A way to see that it runs', 'unknown', 'No web server was found, so this does not apply.'),
  ];
}

export function readiness(files: SourceFile[]): Check[] {
  const has = (test: RegExp) => files.filter((f) => test.test(f.fileName));
  const at = (list: SourceFile[]) => list.map((f) => ({ fileName: f.fileName, line: 1, code: f.fileName }));
  const readme = has(/(^|\/)readme(\.\w+)?$/i).sort((a, b) => a.fileName.length - b.fileName.length)[0];
  const text = readme?.content ?? '';
  const heading = (test: RegExp) => { const i = text.split('\n').findIndex((l) => /^\s*(#|=|\*\*)/.test(l) && test.test(l)); return readme && i >= 0 ? [{ fileName: readme.fileName, line: i + 1, code: text.split('\n')[i].trim().slice(0, 160) }] : []; };
  const inReadme = (id: string, title: string, places: Place[], good: string, bad: string) => (!readme ? check(id, title, 'unknown', 'There is no README to look in. Add it to the review to have this checked.') : places.length ? check(id, title, 'ok', good, places) : check(id, title, 'fix', bad));
  const line = (test: RegExp) => { const rows = text.split('\n'); const i = rows.findIndex((l) => test.test(l)); return i >= 0 ? [{ fileName: readme!.fileName, line: i + 1, code: rows[i].trim().slice(0, 160) }] : []; };
  const tests = files.filter((f) => TEST_FILE.test(f.fileName) && code(f));
  const manifest = has(/(^|\/)(package\.json|requirements[\w-]*\.txt|pyproject\.toml|pom\.xml|build\.gradle(\.kts)?|go\.mod|cargo\.toml|composer\.json|gemfile|\w+\.csproj|pipfile)$/i);
  const programs = files.filter((f) => code(f) && !TEST_FILE.test(f.fileName));
  const { used, missing } = settings(files);
  return [
    readme ? (text.split(/\s+/).length < 60 ? check('readme', 'README', 'fix', 'The README is very short. Say what the project does, for whom, and how to start it.', at([readme])) : check('readme', 'README', 'ok', `The README has ${text.split(/\s+/).length} words.`, at([readme]))) : check('readme', 'README', 'fix', 'No README is part of this review. It is the first thing anybody opens. If you have one, add it and review again. Otherwise the Write tab can draft one from your code.'),
    inReadme('setup', 'How to start it', [...heading(/install|setup|set up|getting started|run|usage|quick ?start|how to/i), ...line(/\b(npm (i|install|run|start)|pip install|python \w|docker (compose|run)|go run|mvn|gradle|cargo run|yarn|pnpm)\b/)].slice(0, 3), 'The README says how to start the project.', 'The README does not say how to install and start the project. Write down every command, from the first one.'),
    inReadme('demo', 'Live demo', line(/https:\/\/(?!(www\.)?(github\.com|img\.shields|npmjs|pypi|nodejs\.org|python\.org|docs\.))[\w.-]+\.\w{2,}/), 'The README has a link that could be the live project. Check below whether it opens.', 'No link to a running version. Recruiters open a link far more often than they start a project themselves.'),
    inReadme('picture', 'A picture of it', line(/!\[[^\]]*\]\(|<img\b/i), 'The README shows what it looks like.', 'Add a screenshot or a short recording near the top.'),
    tests.length ? check('tests', 'Tests', programs.length > tests.length * 8 ? 'look' : 'ok', `${tests.length} test ${tests.length === 1 ? 'file' : 'files'} for ${programs.length} code ${programs.length === 1 ? 'file' : 'files'}.${programs.length > tests.length * 8 ? ' That covers little.' : ''}`, at(tests)) : check('tests', 'Tests', 'fix', 'No test files are part of this review. The Tests tab can write the first ones, and run them.'),
    manifest.length ? check('packages', 'List of packages', 'ok', 'The packages the project needs are written down.', at(manifest)) : check('packages', 'List of packages', search(programs, /^\s*(import|from|const .*require|use |#include)/).length ? 'fix' : 'ok', 'No package.json, requirements.txt or similar file is here. Without it nobody knows what to install.'),
    used.size && missing.length ? check('env', 'Example settings', 'fix', `${missing.length} of ${used.size} settings the code needs are written down nowhere. Add an .env.example with their names, without real values.`, missing) : check('env', 'Example settings', 'ok', used.size ? 'Every setting the code reads is named somewhere.' : 'The code needs no settings.'),
    has(/(^|\/)licen[cs]e(\.\w+)?$/i).length || /licen[cs]e/i.test(text) ? check('licence', 'Licence', 'ok', 'The project says under which licence it can be used.') : check('licence', 'Licence', 'look', 'No licence was found. Without one, nobody else may legally use the code. CodeVerity cannot read a file that is only called LICENSE, so ignore this if you have one.'),
    has(/(^|\/)(\.github\/workflows\/|\.gitlab-ci|azure-pipelines|jenkinsfile|\.circleci\/)/i).length ? check('ci', 'Checks on every change', 'ok', 'The tests run by themselves on every change.', at(has(/\.github\/workflows\/|\.gitlab-ci|azure-pipelines|\.circleci\//i))) : check('ci', 'Checks on every change', 'look', 'No automatic checks were found. A small GitHub Actions file that runs your tests shows that you work like a team.'),
  ];
}

// ── where personal data goes ────────────────────────────────────────────────
const PERSONAL: [name: string, test: RegExp][] = [
  ['Name', /\b(first|last|full|sur|father|mother|user|customer|student|patient)_?name\b/i], ['Email address', /\be_?mail(_?(id|address))?\b/i], ['Phone number', /\b(phone|mobile|whatsapp|contact)(_?(no|number|num))?\b/i],
  ['Address', /\b((home|street|postal|billing|shipping|permanent)_?address|address_?line\d?|pin_?code|zip_?code|postcode)\b/i], ['Date of birth', /\b(dob|birth_?(date|day)|date_?of_?birth)\b/i], ['Aadhaar', /\b(aadha?ar|uidai)\w*\b/i], ['PAN or passport', /\b(pan_?(card|no|number)|passport\w*|voter_?id|driving_?licen[cs]e)\b/i],
  ['Password', /\b(password|passwd|pwd|passcode)\b/i], ['Payment details', /\b(card_?(no|number|num)|cvv|account_?(no|number)|ifsc|upi_?id|iban)\b/i], ['Location', /\b(latitude|longitude|geolocation|gps|user_?location)\b/i], ['Health', /\b(blood_?group|diagnosis|disease|medical_?\w+|prescription)\b/i], ['Gender, religion or caste', /\b(gender|religion|caste)\b/i], ['Device or IP address', /\b(ip_?address|remote_?addr|device_?id|user_?agent)\b/i],
];
export const PRIVACY_STEPS = ['collected', 'stored', 'logged', 'sent'] as const;
type PrivacyStep = (typeof PRIVACY_STEPS)[number];
const STEPS: Record<PrivacyStep, RegExp> = {
  logged: /\bconsole\.\w+\s*\(|\blog(ger|ging)?\.\w+\s*\(|^\s*print(f|ln)?\s*\(|System\.out|\bfmt\.Print|\bLog\.[dewiv]\s*\(|\becho\b/i,
  collected: /\breq(uest)?\.(body|query|params|form|args|json|POST|GET|files|headers)\b|\$_(POST|GET|REQUEST)|\binput\s*\(|<input\b|<select\b|<textarea\b|\bname\s*=\s*["']|@RequestParam|@RequestBody|\bprompt\s*\(|FormData|\bScanner\b/i,
  stored: /\b(insert|create|save|update|upsert|add|push|set(Item)?|put|write|execute|commit|bulk_create|insertOne|insertMany)\b\s*\(|\blocalStorage\b|\bsessionStorage\b|\bcookie|\b(Column|mapped_column|\w+Field|varchar|text|String|z\.\w+)\b.*[,(:]|\bcreate\s+table\b/i,
  sent: /\bfetch\s*\(|\baxios\b|\brequests\.\w+\s*\(|\bsend(Mail|_mail|Email|Message|SMS)?\s*\(|\banalytics\b|\bgtag\s*\(|\bres\.(json|send)\s*\(|\bjsonify\s*\(|\bmixpanel\b|\bsentry\b/i,
};
export type Privacy = { data: { name: string; places: Record<PrivacyStep, Place[]>; other: number }[]; checks: Check[] };

export function privacy(files: SourceFile[]): Privacy {
  const some = files.filter((f) => (code(f) || f.language === 'sql' || f.language === 'html' || /\.prisma$/.test(f.fileName)) && !TEST_FILE.test(f.fileName));
  const data = PERSONAL.flatMap(([name, test]) => {
    const places: Record<PrivacyStep, Place[]> = { collected: [], stored: [], logged: [], sent: [] };
    let other = 0;
    for (const f of some) f.content.split('\n').forEach((l, i) => {
      if (l.length > 2000 || commented(l) || !test.test(l)) return;
      const spot = { fileName: f.fileName, line: i + 1, code: l.trim().slice(0, 160) };
      const steps = f.language === 'sql' ? ['stored' as const] : PRIVACY_STEPS.filter((s) => STEPS[s].test(l));
      // A line that only prints the word, such as "Enter your email", gives nothing away.
      const only = steps.filter((s) => s !== 'logged' || test.test(l.replace(/(["'`])(?:(?!\1|\$\{|\{).)*\1/g, '')) || /\{[^}]*\}/.test(l) && test.test((l.match(/\{([^}]*)\}/g) ?? []).join(' ')));
      if (!only.length) { other += 1; return; }
      for (const s of only) if (places[s].length < LISTED) places[s].push(spot);
    });
    return other || PRIVACY_STEPS.some((s) => places[s].length) ? [{ name, places, other }] : [];
  });
  const all = some.map((f) => f.content).join('\n');
  const logged = data.flatMap((d) => d.places.logged);
  const passwords = data.find((d) => d.name === 'Password');
  const browser = data.flatMap((d) => d.places.stored).filter((p) => /localStorage|sessionStorage|cookie/i.test(p.code));
  const hashed = /\b(bcrypt|argon2|scrypt|pbkdf2|make_password|set_password|generate_password_hash|password_hash|PasswordEncoder)\b/i.test(all);
  const deletes = /\b(delete|destroy|remove)_?(user|account|profile|customer|student|patient)|\/account["'`].*delete|on delete cascade/i.test(all);
  return { data, checks: !data.length ? [] : [
    found('logged', 'Personal data in the logs', logged, 'Logs are kept for a long time and read by many people. Log an id instead.', 'No personal data was found in log lines.'),
    passwords?.places.stored.length || passwords?.places.collected.length ? (hashed ? check('hash', 'Passwords', 'ok', 'A proper password hash is used somewhere in the code.') : check('hash', 'Passwords', 'fix', 'Passwords come in, but no password hash such as bcrypt or argon2 was found. If you store them, they must be hashed.', [...passwords.places.stored, ...passwords.places.collected])) : check('hash', 'Passwords', 'ok', 'No passwords are stored or collected in this code.'),
    found('browser', 'Personal data kept in the browser', browser, 'Any script on the page can read this, and it stays on shared computers.', 'No personal data is written into the browser storage.', 'look'),
    deletes ? check('erase', 'People can have their data deleted', 'ok', 'There is code that deletes people or their data.') : check('erase', 'People can have their data deleted', 'look', 'No code that deletes a person or their data was found. India\'s data protection law (DPDP) and the GDPR both give people that right.'),
    /\b(consent|privacy_?policy|terms|i agree)\b/i.test(all) ? check('consent', 'People are asked first', 'ok', 'The code mentions consent or a privacy policy.') : check('consent', 'People are asked first', data.some((d) => d.places.collected.length) ? 'look' : 'ok', data.some((d) => d.places.collected.length) ? 'Personal data is collected, but no consent or privacy policy is mentioned.' : 'No personal data is collected in this code.'),
  ] };
}

// ── time, names, money ──────────────────────────────────────────────────────
export function region(files: SourceFile[]): Check[] {
  const some = { pick: (f: SourceFile) => code(f) || f.language === 'html' };
  return [
    found('zone', 'Times without a time zone', search(files, /\bdatetime\.(now|utcnow)\(\s*\)|\bdatetime\.today\(\)|\bLocalDateTime\.now\(\)|\bDateTime\.Now\b|\bnew Date\(\)\.(getHours|getDate|getDay|toDateString)\b|\btoISOString\(\)\.(slice\(0,\s*10\)|split\(\s*["']T)/), 'It is 23:30 on Monday in London when it is already 05:00 on Tuesday in Kolkata. Store times with a zone, and choose the zone when you work out a day.', 'No times without a zone were found.'),
    found('order', 'Dates that can be read two ways', search(files, /%m\/%d|MM\/dd|mm\/dd|M\/D\/Y|new Date\(\s*["'`]\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/), '03/04/2026 is 3 April in India and 4 March in the USA. Write the month as a word, or use 2026-04-03.', 'No dates with an unclear order were found.'),
    found('names', 'Rules about names', search(files, /\^\[a-zA-Z(\\s| )?\]\{?[+*\d]|\^\[A-Za-z(\\s| )?\]|(first|last)_?name\b.*\b(required|not null|isEmpty|min(length)?)\b|name\.split\(\s*["'`] ["'`]\s*\)\s*\[\s*1\s*\]|\bfirst,\s*last\s*=\s*\w+\.split/i, some), 'Try "Sunita", "M. S. Swaminathan", "Zoë" and "সুমিত্রা সেন". Ask for one full name and accept any letters.', 'No rules that turn names away were found.'),
    found('phone', 'Phone numbers and PIN codes', search(files, /\^?\\d\{(10|3)\}[^\d]{0,6}(\\d\{\d\}|\$|["'/])|\b(phone|mobile)\b.*(length|len\().*\b(10)\b|\bzip\b.*\\d\{5\}/i, some), 'Test with +91 98765 43210, 098765 43210 and a number from another country. An Indian PIN code has six digits.', 'No rules for one country\'s phone numbers or postcodes were found.', 'look'),
    found('money', 'Money', search(files, /["'`]\$["'`]\s*\+|["'`]\$ ?["'`]\s*,|\$\$\{|["'`]\$\{?["'`]?\s*\+|f["']\$\{|toFixed\(2\)|parseFloat\([^)]*(price|amount|total|rupee)|float\([^)]*(price|amount|total|rupee)/i, some), '₹1234567.5 should be written ₹12,34,567.50. Use Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }) or babel, and count money in whole paise.', 'No hand-made money formats were found.', 'look'),
    found('grouping', 'Large numbers', search(files, /\{:,|toLocaleString\(\s*\)|toLocaleString\(\s*["']en-US|:,\.?\d*f?\}|NumberFormat\(\s*["']en-US/), 'These write 1,234,567, or whatever the computer is set to. In India it is 12,34,567, and in words lakh and crore.', 'No fixed grouping of digits was found.', 'look'),
    found('letters', 'Letters outside English', search(files, /encode\(\s*["']ascii|encoding\s*=\s*["'](ascii|latin-1|cp1252)|\.charCodeAt\(|open\([^)]*["'][rwa]t?["']\s*\)|FileReader\([^)]*\)/), 'Text in Hindi, Bengali or with an emoji can break here. Name UTF-8 when you open files, and do not count on one letter being one byte.', 'No code that breaks other scripts was found.', 'look'),
  ];
}
