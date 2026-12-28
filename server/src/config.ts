import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Load server/.env when it exists. On Render the variables come from its dashboard instead.
// Tests never read it, so they cannot touch the real database.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile) && process.env.NODE_ENV !== 'test' && !process.env.NODE_TEST_CONTEXT) process.loadEnvFile(envFile);

const text = (value: string | undefined) => (value ?? '').trim();

function numberOr(value: string | undefined, fallback: number): number {
  const n = Number(text(value) || NaN);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  port: numberOr(process.env.PORT, 8810),
  // Browser origins allowed to call the API (comma-separated).
  clientOrigins: (text(process.env.CLIENT_ORIGIN) || 'http://localhost:5270').split(',').map((s) => s.trim()).filter(Boolean),
  // How many proxies stand in front of the app (three on Render), so that rate limits see the visitor's own address.
  trustProxy: numberOr(process.env.TRUST_PROXY, 0),
  requestsPerMinute: numberOr(process.env.REQUESTS_PER_MINUTE, 120),
  submissionsPerMinute: numberOr(process.env.SUBMISSIONS_PER_MINUTE, 10),
  supabaseUrl: text(process.env.SUPABASE_URL).replace(/\/+$/, ''),
  supabaseSecretKey: text(process.env.SUPABASE_SECRET_KEY),
  geminiApiKey: text(process.env.GEMINI_API_KEY),
  // Asked in this order. Each has its own free daily limit, so the later ones are the spare ones.
  aiModels: (text(process.env.AI_MODELS) || 'gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite').split(',').map((s) => s.trim()).filter(Boolean),
  // Asked when none of those can answer. Any service with an OpenAI-like address.
  backupAiUrl: text(process.env.BACKUP_AI_URL),
  backupAiKey: text(process.env.BACKUP_AI_KEY),
  backupAiModel: text(process.env.BACKUP_AI_MODEL),
  // What people are told about where their code may go.
  backupAiName: text(process.env.BACKUP_AI_NAME),
  // Free plans refuse long questions. About four characters are one token.
  backupAiMaxChars: numberOr(process.env.BACKUP_AI_MAX_CHARS, 24_000),
  // Optional: 5000 requests to GitHub an hour instead of 60.
  githubToken: text(process.env.GITHUB_TOKEN),
  brevoApiKey: text(process.env.BREVO_API_KEY),
  mailFrom: text(process.env.MAIL_FROM),
  // Encrypts the keys of connected services in the database. Without it nothing can be connected.
  secretsKey: text(process.env.SECRETS_KEY),
  // Notifications on phones: a key pair made with "npx web-push generate-vapid-keys".
  vapidPublicKey: text(process.env.VAPID_PUBLIC_KEY),
  vapidPrivateKey: text(process.env.VAPID_PRIVATE_KEY),
  // Google Classroom.
  googleClientId: text(process.env.GOOGLE_CLIENT_ID),
  googleClientSecret: text(process.env.GOOGLE_CLIENT_SECRET),
  // Where the links in emails go.
  appUrl: (text(process.env.APP_URL) || text(process.env.CLIENT_ORIGIN).split(',')[0].trim() || 'http://localhost:5270').replace(/\/+$/, ''),
  // The free limits are shared by everyone using this server, so each person gets a share.
  aiRequestsPerDay: numberOr(process.env.AI_REQUESTS_PER_DAY, 30),
};

export type Config = typeof config;
