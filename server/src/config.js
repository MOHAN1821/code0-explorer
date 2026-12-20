import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '../..');
export const DATA_DIR = path.resolve(__dirname, '../data');
export const REPOS_DIR = path.join(DATA_DIR, 'repos');
export const SAMPLE_PATH = path.join(ROOT, 'sample-repos', 'shop-api');
export const CLIENT_DIR = path.join(ROOT, 'client');
export const CLIENT_DIST = path.join(CLIENT_DIR, 'dist');

fs.mkdirSync(REPOS_DIR, { recursive: true });

// App secret: used to sign sessions and encrypt stored API keys.
function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = path.join(DATA_DIR, 'app-secret.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/code0_explorer',
  useMongo: process.env.USE_MONGO !== 'false',
  secret: loadSecret(),
  // Optional server-wide AI defaults (each user can override in Settings)
  ai: {
    provider: process.env.AI_PROVIDER || (process.env.OPENAI_API_KEY ? 'openai' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'none'),
    apiKey: process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY || '',
    baseUrl: process.env.AI_BASE_URL || '',
    model: process.env.AI_MODEL || '',
  },
  githubToken: process.env.GITHUB_TOKEN || '',
  maxRepoDownloadMb: Number(process.env.MAX_REPO_MB) || 200,
};

const key = crypto.createHash('sha256').update(`enc:${config.secret}`).digest();

export function encrypt(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}

export function decrypt(payload) {
  if (!payload) return '';
  try {
    const [iv, tag, data] = payload.split('.').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export const mask = (k) => (k ? `${k.slice(0, 4)}…${k.slice(-4)}` : '');
