// GitHub integration: parse repo URLs, read metadata, download + extract the repository tarball.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as tar from 'tar';

const API = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');

export function parseGitHubUrl(input) {
  const s = (input || '').trim().replace(/\.git$/, '').replace(/\/$/, '');
  let m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^?#]+))?/i);
  if (!m) m = s.match(/^git@github\.com:([\w.-]+)\/([\w.-]+)$/i);
  if (!m) m = s.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) return null;
  return { owner: m[1], repo: m[2], ref: m[3] || null };
}

function headers(token) {
  const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'code0-explorer', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function gh(url, token) {
  let res = await fetch(url, { headers: headers(token) });
  // a stale or wrong token shouldn't block public repositories: retry anonymously
  if (res.status === 401 && token) res = await fetch(url, { headers: headers(null) });
  if (res.status === 404) throw new Error('Repository not found. If it is private, add a GitHub token in Settings.');
  if (res.status === 401) throw new Error('GitHub rejected the token. Check it in Settings.');
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') throw new Error('GitHub API rate limit reached. Add a GitHub token in Settings to raise the limit.');
  if (res.status === 403) throw new Error('GitHub refused the request (HTTP 403). Check your network/proxy, or add a GitHub token in Settings.');
  if (!res.ok) throw new Error(`GitHub API error ${res.status}`);
  return res.json();
}

export async function getRepoMeta({ owner, repo, ref }, token) {
  const meta = await gh(`${API}/repos/${owner}/${repo}`, token);
  const branch = ref || meta.default_branch;
  let sha = null;
  try {
    const c = await gh(`${API}/repos/${owner}/${repo}/commits/${encodeURIComponent(branch)}`, token);
    sha = c.sha;
  } catch {
    /* sha is optional */
  }
  return {
    owner: meta.owner.login,
    repo: meta.name,
    fullName: meta.full_name,
    description: meta.description,
    stars: meta.stargazers_count,
    private: meta.private,
    defaultBranch: meta.default_branch,
    ref: branch,
    sha,
    url: meta.html_url,
    sizeKb: meta.size,
    language: meta.language,
  };
}

export async function downloadRepo(meta, destDir, token, { maxMb = 200, onProgress = () => {} } = {}) {
  if (meta.sizeKb && meta.sizeKb / 1024 > maxMb) throw new Error(`Repository is about ${Math.round(meta.sizeKb / 1024)} MB, above the ${maxMb} MB limit (MAX_REPO_MB).`);
  const url = `${API}/repos/${meta.owner}/${meta.repo}/tarball/${encodeURIComponent(meta.sha || meta.ref)}`;
  let res = await fetch(url, { headers: headers(token), redirect: 'follow' });
  if (res.status === 401 && token) res = await fetch(url, { headers: headers(null), redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  let bytes = 0;
  const limit = maxMb * 1024 * 1024;
  const counter = new (await import('node:stream')).Transform({
    transform(chunk, _enc, cb) {
      bytes += chunk.length;
      if (bytes > limit) return cb(new Error(`Download exceeded ${maxMb} MB limit`));
      onProgress(bytes);
      cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), counter, tar.x({ cwd: destDir, strip: 1 }));
  return { bytes, path: path.resolve(destDir) };
}

export async function checkToken(token) {
  const u = await gh(`${API}/user`, token);
  return { login: u.login, name: u.name, avatarUrl: u.avatar_url };
}
