import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MASK, maskSecrets } from '../src/secrets.ts';

// Fake values, joined at run time so that no scanner mistakes this file for a leak.
const x = (n: number) => 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8yZ0'.repeat(10).slice(0, n);
const secrets: Record<string, string> = {
  aws: 'AKIA' + 'QWERTYUIOP234567',
  github: 'ghp' + '_' + x(36),
  githubFine: 'github' + '_pat_' + x(82),
  google: 'AIza' + x(35),
  gemini: 'AQ' + '.' + x(50),
  slack: 'xoxb' + '-123456789012-' + x(24),
  stripe: 'sk' + '_live_' + x(24),
  supabase: 'sb' + '_secret_' + x(31),
  openai: 'sk' + '-proj-' + x(48),
  npm: 'npm' + '_' + x(36),
  sendgrid: 'SG' + '.' + x(22) + '.' + x(43),
  jwt: 'eyJ' + x(30) + '.eyJ' + x(60) + '.' + x(43),
};

test('known key formats are masked wherever they appear, even in comments', () => {
  for (const [name, value] of Object.entries(secrets)) {
    for (const code of [`call("${value}")`, `# old: ${value}`, `Bearer ${value}`]) {
      const r = maskSecrets(code);
      assert.ok(!r.code.includes(value.slice(6)), `${name}: ${r.code}`);
      assert.equal(r.found.length, 1, name);
    }
  }
});

test('values assigned to a telling name are masked in every language', () => {
  const lines = [
    `const dbPassword = "hunter2!";`,
    `const o = { password: 'letmein' };`,
    `{"client_secret": "s3cr3t-value"}`,
    `password: str = "hunter2"`,
    `os.environ["API_TOKEN"] = "abc123def456"`,
    `private static final String PASSWORD = "p@ss'word";`,
    `const char password[] = "topsecret";`,
    `std::string api_key = "9f8e7d6c5b4a";`,
    `if (password == "admin123") {`,
    `const password2 = \`hunter2\`;`,
    `PWD = r"C0rrect\\"horse"`,
  ];
  for (const line of lines) {
    const r = maskSecrets(line);
    assert.equal(r.found.length, 1, line);
    assert.match(r.code, new RegExp(`(["'\`])${MASK}\\1`), r.code);
  }
});

test('ordinary code is left exactly as it was', () => {
  const code = [
    `const token = "identifier";`,
    `label: { password: "Enter your password" }`,
    `<input type="password" name="password" autocomplete="current-password">`,
    `const password = process.env.DB_PASSWORD;`,
    `const token = \`\${user}-\${id}1\`;`,
    `const API_KEY = "YOUR_API_KEY";`,
    `tokenType = "Bearer1234"`,
    `apiKey: "GEMINI_API_KEY"`,
    `password = getpass("Password: ")`,
    `const key = "ArrowLeft1";`,
    `password = "";`,
    `url = "https://example.com:8080/a@b"`,
    `const pk = "pk${'_live_'}${x(24)}";`,
  ].join('\n');
  const r = maskSecrets(code);
  assert.equal(r.code, code);
  assert.deepEqual(r.found, []);
});

test('only the password part of a connection address is masked', () => {
  assert.equal(maskSecrets('db = "postgres://admin:s3cret@db.host:5432/app"').code, `db = "postgres://admin:${MASK}@db.host:5432/app"`);
});

test('private keys are masked and the code around them stays valid, line for line', () => {
  const body = [x(64), x(64), x(20)];
  const plain = ['a = 1', 'k = """-----BEGIN RSA PRIVATE KEY-----', ...body, '-----END RSA PRIVATE KEY-----"""', 'password = "hunter2"'].join('\n');
  const r = maskSecrets(plain);
  assert.ok(!r.code.includes(x(20)));
  assert.equal(r.code.split('\n').length, plain.split('\n').length);
  assert.deepEqual(r.found, [{ line: 3, kind: 'Private key' }, { line: 7, kind: 'Password' }]);

  const joined = ['"-----BEGIN PRIVATE KEY-----\\n" +', ...body.map((b) => `"${b}\\n" +`), '"-----END PRIVATE KEY-----"'].join('\n');
  assert.equal(maskSecrets(joined).code.split('\n')[1], `"${MASK}\\n" +`);
});

test('several secrets on one line are all masked, and masking twice changes nothing', () => {
  const once = maskSecrets(`f(password="hunter2", secret="swordfish", k="${secrets.aws}")`);
  assert.equal(once.code, `f(password="${MASK}", secret="${MASK}", k="${MASK}")`);
  assert.equal(once.found.length, 3);
  const again = maskSecrets(once.code);
  assert.equal(again.code, once.code);
  assert.equal(again.found.length, 3); // still written in the code, so still reported
});

test('the largest allowed file is scanned quickly, whatever it contains', () => {
  for (const unit of ['a', 'password', 'password=', 'a:', 'a://b:', 'eyJ', 'sk-', '-----BEGIN PRIVATE KEY-----', 'token: "\\', '" ', 'password="abcdef" ', `${MASK} `, `${MASK}\n`]) {
    const started = performance.now();
    maskSecrets(unit.repeat(Math.ceil(200_000 / unit.length)));
    const ms = performance.now() - started;
    assert.ok(ms < 2000, `${unit}: ${Math.round(ms)} ms`);
  }
});
