// Shared services: indexing pipeline, index cache, file access, settings, activity log.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { indexRepository, splitLines } from './indexer.js';
import { RepoIndex } from './answerEngine.js';
import { config, decrypt, REPOS_DIR } from './config.js';
import { resolveAiConfig } from './ai.js';
import { downloadRepo, getRepoMeta } from './github.js';
import { updateJob, finishJob, failJob } from './jobs.js';

export function createServices(store) {
  const col = (n) => store.collection(n);
  const cache = new Map();

  async function getRepo(userId, repoId) {
    const repo = await col('repos').findOne({ id: repoId });
    if (!repo || repo.ownerId !== userId) return null;
    return repo;
  }

  async function loadIndex(repo) {
    const key = `${repo.id}:${repo.indexedAt}`;
    if (cache.has(key)) return cache.get(key);
    const [symbols, files, issues] = await Promise.all([col('symbols').find({ repoId: repo.id }), col('files').find({ repoId: repo.id }), col('issues').find({ repoId: repo.id })]);
    const idx = new RepoIndex(repo, symbols, files, { issues });
    for (const k of cache.keys()) if (k.startsWith(`${repo.id}:`)) cache.delete(k);
    cache.set(key, idx);
    return idx;
  }

  function safePath(repo, file) {
    const root = path.resolve(repo.rootPath);
    const abs = path.resolve(root, file);
    if (abs !== root && !abs.startsWith(root + path.sep)) return null;
    return abs;
  }

  function readLines(repo, file) {
    const abs = safePath(repo, file);
    if (!abs || !fs.existsSync(abs)) return null;
    try {
      return splitLines(fs.readFileSync(abs, 'utf8'));
    } catch {
      return null;
    }
  }

  async function logActivity(userId, type, message, repoId = null, meta = {}) {
    await col('activities').insertOne({ id: crypto.randomUUID(), userId, type, message, repoId, meta, createdAt: new Date().toISOString() });
  }

  async function getSettings(userId) {
    return (await col('settings').findOne({ userId })) || { userId, ai: { provider: 'none' }, github: {} };
  }

  async function getAiConfig(userId) {
    const s = await getSettings(userId);
    return resolveAiConfig({ ...(s.ai || {}), apiKey: decrypt(s.ai?.apiKeyEnc) }, config.ai);
  }

  async function getGithubToken(userId) {
    const s = await getSettings(userId);
    return decrypt(s.github?.tokenEnc) || config.githubToken;
  }

  // Full indexing pipeline: (optionally download) → index → persist → history diff
  async function runIndexJob(job, repo, { trigger }) {
    const startedAt = new Date().toISOString();
    try {
      await col('repos').updateOne({ id: repo.id }, { status: 'indexing', lastError: null });
      if (repo.source === 'github') {
        updateJob(job.id, { stage: 'fetching', message: 'Reading repository metadata from GitHub…', progress: 3 });
        const token = await getGithubToken(repo.ownerId);
        const meta = await getRepoMeta({ owner: repo.github.owner, repo: repo.github.repo, ref: repo.github.requestedRef || null }, token);
        updateJob(job.id, { stage: 'downloading', message: `Downloading ${meta.fullName}@${meta.ref}…`, progress: 8 });
        const dest = path.join(REPOS_DIR, repo.id);
        await downloadRepo(meta, dest, token, {
          maxMb: config.maxRepoDownloadMb,
          onProgress: (bytes) => updateJob(job.id, { message: `Downloading ${meta.fullName}… ${(bytes / 1024 / 1024).toFixed(1)} MB`, progress: Math.min(30, 8 + Math.round(bytes / 1024 / 1024)) }),
        });
        repo.rootPath = dest;
        repo.github = { ...repo.github, ...meta };
        await col('repos').updateOne({ id: repo.id }, { rootPath: dest, github: repo.github });
      }
      const base = repo.source === 'github' ? 30 : 5;
      const result = await indexRepository(repo.rootPath, (p) => {
        const pct = p.total ? base + Math.round((p.processed / p.total) * (90 - base)) : base;
        updateJob(job.id, { stage: p.stage, progress: pct, message: p.stage === 'parsing' ? `Analyzing ${p.processed}/${p.total} files${p.file ? `: ${p.file}` : ''}` : p.stage === 'linking' ? 'Linking calls and routes…' : 'Scanning files…' });
      });
      updateJob(job.id, { stage: 'saving', progress: 92, message: 'Saving index…' });

      const prevFiles = await col('files').find({ repoId: repo.id });
      const prevMap = new Map(prevFiles.map((f) => [f.path, f.hash]));
      const nextMap = new Map(result.files.map((f) => [f.path, f.hash]));
      const changes = {
        added: [...nextMap.keys()].filter((p) => !prevMap.has(p)),
        removed: [...prevMap.keys()].filter((p) => !nextMap.has(p)),
        modified: [...nextMap.keys()].filter((p) => prevMap.has(p) && prevMap.get(p) !== nextMap.get(p)),
      };

      await Promise.all(['symbols', 'files', 'issues'].map((c) => col(c).deleteMany({ repoId: repo.id })));
      await col('symbols').insertMany(result.symbols.map((s) => ({ ...s, id: crypto.randomUUID(), repoId: repo.id })));
      await col('files').insertMany(result.files.map((f) => ({ ...f, repoId: repo.id })));
      await col('issues').insertMany(result.issues.map((i) => ({ ...i, id: crypto.randomUUID(), repoId: repo.id })));
      const indexedAt = new Date().toISOString();
      const patch = {
        status: 'ready',
        rootPath: result.rootPath,
        indexedAt,
        git: repo.source === 'github' ? { branch: repo.github.ref, commit: repo.github.sha?.slice(0, 7) || null } : result.git,
        stats: { ...result.stats, issues: result.issues.length },
        routes: result.routes,
        entryPoints: result.entryPoints,
        dependencies: result.dependencies,
        skipped: result.skipped.slice(0, 200),
        lastError: null,
      };
      await col('repos').updateOne({ id: repo.id }, patch);
      const run = {
        id: crypto.randomUUID(),
        repoId: repo.id,
        ownerId: repo.ownerId,
        trigger,
        startedAt,
        finishedAt: indexedAt,
        durationMs: Date.now() - new Date(startedAt).getTime(),
        indexDurationMs: result.stats.durationMs,
        status: 'success',
        stats: patch.stats,
        commit: patch.git?.commit || null,
        changes: prevFiles.length ? { added: changes.added.length, removed: changes.removed.length, modified: changes.modified.length, sample: [...changes.modified, ...changes.added].slice(0, 10) } : null,
      };
      await col('indexRuns').insertOne(run);
      await logActivity(repo.ownerId, trigger === 'initial' ? 'repo_indexed' : 'repo_reindexed', `${trigger === 'initial' ? 'Indexed' : 'Re-indexed'} ${repo.name}: ${result.stats.files} files, ${result.stats.symbols} symbols`, repo.id);
      finishJob(job.id, { stage: 'done', message: `Indexed ${result.stats.files} files and ${result.stats.symbols} symbols in ${(run.durationMs / 1000).toFixed(1)} s`, repoId: repo.id });
    } catch (err) {
      console.error('[index]', err);
      await col('repos').updateOne({ id: repo.id }, { status: repo.indexedAt ? 'ready' : 'error', lastError: err.message });
      await col('indexRuns').insertOne({ id: crypto.randomUUID(), repoId: repo.id, ownerId: repo.ownerId, trigger, startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - new Date(startedAt).getTime(), status: 'failed', error: err.message });
      await logActivity(repo.ownerId, 'repo_failed', `Indexing ${repo.name} failed: ${err.message}`, repo.id);
      failJob(job.id, err);
    }
  }

  return { col, getRepo, loadIndex, readLines, safePath, logActivity, getSettings, getAiConfig, getGithubToken, runIndexJob, cache };
}
