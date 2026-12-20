// Repositories, indexing jobs, explorer (files, symbols, graphs), analysis exports.
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { wrap } from './auth.js';
import { createJob, getJob, listJobs } from '../jobs.js';
import { parseGitHubUrl } from '../github.js';
import { SAMPLE_PATH, REPOS_DIR } from '../config.js';
import { hash, splitLines, rangeHash } from '../indexer.js';
import { moduleGraph, callGraph, architectureMermaid, complexityReport, onboardingMarkdown, architectureReport, brief, SEVERITY_ORDER } from '../analysis.js';
import { explainWithAI, chatComplete, SYSTEM_PROMPT } from '../ai.js';
import { answerQuestion, toMessage } from '../answerEngine.js';

const publicRepo = ({ routes, entryPoints, dependencies, skipped, ...r }) => ({
  ...r,
  routeCount: routes?.length || 0,
  entryPointCount: entryPoints?.length || 0,
  dependencyCount: dependencies?.length || 0,
});

export function repoRoutes(svc) {
  const r = Router();
  const { col } = svc;

  // middleware: load repo owned by the user
  const withRepo = wrap(async (req, res, next) => {
    const repo = await svc.getRepo(req.user.id, req.params.id);
    if (!repo) return res.status(404).json({ error: 'Repository not found' });
    req.repo = repo;
    next();
  });
  const withIndex = wrap(async (req, res, next) => {
    if (!req.repo.indexedAt) return res.status(409).json({ error: 'This repository has not finished indexing yet.' });
    req.index = await svc.loadIndex(req.repo);
    next();
  });

  async function startIndex(user, repo, trigger) {
    const job = createJob(user.id, 'index', `${trigger === 'initial' ? 'Indexing' : 'Re-indexing'} ${repo.name}`);
    job.repoId = repo.id;
    svc.runIndexJob(job, repo, { trigger });
    return job;
  }

  async function createRepo(user, data) {
    const repo = { id: crypto.randomUUID(), ownerId: user.id, status: 'queued', createdAt: new Date().toISOString(), indexedAt: null, stats: null, ...data };
    await col('repos').insertOne(repo);
    await col('users').updateOne({ id: user.id }, { activeRepoId: repo.id });
    return repo;
  }

  // ---- list / create ----
  r.get('/repos', wrap(async (req, res) => {
    const q = String(req.query.q || '').toLowerCase();
    let repos = await col('repos').find({ ownerId: req.user.id }, { sort: { createdAt: -1 } });
    if (q) repos = repos.filter((x) => x.name.toLowerCase().includes(q) || (x.github?.fullName || x.rootPath || '').toLowerCase().includes(q) || Object.keys(x.stats?.languages || {}).some((l) => l.toLowerCase().includes(q)));
    if (req.query.source) repos = repos.filter((x) => x.source === req.query.source);
    res.json({ repos: repos.map(publicRepo), activeRepoId: req.user.activeRepoId || null });
  }));

  r.post('/repos/local', wrap(async (req, res) => {
    const target = String(req.body?.path || '').trim().replace(/^["']|["']$/g, '');
    if (!target) return res.status(400).json({ error: 'Enter the folder path to index.' });
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return res.status(400).json({ error: `Folder not found or not a directory: ${target}` });
    const resolved = path.resolve(target);
    const existing = (await col('repos').find({ ownerId: req.user.id })).find((x) => x.rootPath === resolved && x.source !== 'github');
    if (existing) {
      const job = await startIndex(req.user, existing, 'reindex');
      return res.status(202).json({ repo: publicRepo(existing), job, existing: true });
    }
    const repo = await createRepo(req.user, { name: String(req.body?.name || '').trim() || path.basename(resolved), source: resolved === SAMPLE_PATH ? 'sample' : 'local', rootPath: resolved });
    const job = await startIndex(req.user, repo, 'initial');
    res.status(202).json({ repo: publicRepo(repo), job });
  }));

  r.post('/repos/sample', wrap(async (req, res) => {
    const existing = (await col('repos').find({ ownerId: req.user.id })).find((x) => x.source === 'sample');
    if (existing) {
      const job = await startIndex(req.user, existing, 'reindex');
      return res.status(202).json({ repo: publicRepo(existing), job, existing: true });
    }
    const repo = await createRepo(req.user, { name: 'shop-api (sample)', source: 'sample', rootPath: SAMPLE_PATH });
    const job = await startIndex(req.user, repo, 'initial');
    res.status(202).json({ repo: publicRepo(repo), job });
  }));

  r.post('/repos/github', wrap(async (req, res) => {
    const parsed = parseGitHubUrl(req.body?.url);
    if (!parsed) return res.status(400).json({ error: 'Enter a GitHub repository URL like https://github.com/owner/repo' });
    const ref = String(req.body?.ref || '').trim() || parsed.ref;
    const fullName = `${parsed.owner}/${parsed.repo}`;
    const existing = (await col('repos').find({ ownerId: req.user.id })).find((x) => x.source === 'github' && x.github?.fullName?.toLowerCase() === fullName.toLowerCase());
    if (existing) {
      const job = await startIndex(req.user, existing, 'reindex');
      return res.status(202).json({ repo: publicRepo(existing), job, existing: true });
    }
    const repo = await createRepo(req.user, { name: parsed.repo, source: 'github', rootPath: path.join(REPOS_DIR, 'pending'), github: { owner: parsed.owner, repo: parsed.repo, fullName, requestedRef: ref || null, url: `https://github.com/${fullName}` } });
    const job = await startIndex(req.user, repo, 'initial');
    res.status(202).json({ repo: publicRepo(repo), job });
  }));

  // ---- jobs ----
  r.get('/jobs', (req, res) => res.json({ jobs: listJobs(req.user.id, { active: req.query.active === '1' }) }));
  r.get('/jobs/:jobId', (req, res) => {
    const j = getJob(req.params.jobId);
    if (!j || j.userId !== req.user.id) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: j });
  });

  // ---- single repo ----
  r.get('/repos/:id', withRepo, (req, res) => res.json({ repo: req.repo }));

  r.patch('/repos/:id', withRepo, wrap(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name cannot be empty.' });
    await col('repos').updateOne({ id: req.repo.id }, { name });
    res.json({ repo: publicRepo({ ...req.repo, name }) });
  }));

  r.post('/repos/:id/activate', withRepo, wrap(async (req, res) => {
    await col('users').updateOne({ id: req.user.id }, { activeRepoId: req.repo.id });
    res.json({ ok: true, activeRepoId: req.repo.id });
  }));

  r.post('/repos/:id/reindex', withRepo, wrap(async (req, res) => {
    if (req.repo.status === 'indexing') return res.status(409).json({ error: 'Already indexing.' });
    const job = await startIndex(req.user, req.repo, 'reindex');
    res.status(202).json({ job });
  }));

  r.delete('/repos/:id', withRepo, wrap(async (req, res) => {
    const id = req.repo.id;
    await Promise.all(['symbols', 'files', 'issues', 'indexRuns', 'probes', 'verifications'].map((c) => col(c).deleteMany({ repoId: id })));
    const convs = await col('conversations').find({ repoId: id });
    for (const c of convs) await col('messages').deleteMany({ conversationId: c.id });
    await col('conversations').deleteMany({ repoId: id });
    await col('repos').deleteMany({ id });
    if (req.repo.source === 'github') fs.rmSync(path.join(REPOS_DIR, id), { recursive: true, force: true });
    if (req.user.activeRepoId === id) {
      const next = (await col('repos').find({ ownerId: req.user.id }, { sort: { createdAt: -1 } }))[0];
      await col('users').updateOne({ id: req.user.id }, { activeRepoId: next?.id || null });
    }
    await svc.logActivity(req.user.id, 'repo_removed', `Removed ${req.repo.name}`);
    res.json({ ok: true });
  }));

  r.get('/repos/:id/history', withRepo, wrap(async (req, res) => {
    res.json({ runs: await col('indexRuns').find({ repoId: req.repo.id }, { sort: { startedAt: -1 }, limit: 50 }) });
  }));

  r.get('/repos/:id/freshness', withRepo, withIndex, wrap(async (req, res) => {
    const changed = [];
    const deleted = [];
    for (const f of req.index.files) {
      const lines = svc.readLines(req.repo, f.path);
      if (!lines) deleted.push(f.path);
      else if (hash(lines.join('\n')) !== f.hash) changed.push(f.path);
    }
    res.json({ fresh: !changed.length && !deleted.length, changed, deleted, indexedAt: req.repo.indexedAt });
  }));

  // ---- explorer ----
  r.get('/repos/:id/tree', withRepo, withIndex, (req, res) => {
    const issuesBy = {};
    for (const i of req.index.issues) issuesBy[i.file] = (issuesBy[i.file] || 0) + 1;
    res.json({ files: req.index.files.map((f) => ({ path: f.path, language: f.language, lines: f.lines, size: f.size, symbols: f.symbolCount, isTest: f.isTest, complexityMax: f.complexityMax, issues: issuesBy[f.path] || 0 })).sort((a, b) => a.path.localeCompare(b.path)) });
  });

  r.get('/repos/:id/file', withRepo, withIndex, (req, res) => {
    const file = String(req.query.path || '');
    const meta = req.index.fileByPath.get(file);
    const lines = svc.readLines(req.repo, file);
    if (!lines) return res.status(404).json({ error: 'File not found on disk. Re-index the repository.' });
    const imports = Object.entries(meta?.imports || {}).map(([local, target]) => ({ local, target, internal: req.index.fileByPath.has(target) }));
    const importedBy = req.index.files.filter((f) => Object.values(f.imports || {}).includes(file)).map((f) => f.path);
    res.json({
      path: file,
      language: meta?.language || 'Other',
      content: lines.join('\n'),
      lines: lines.length,
      changedSinceIndex: meta ? hash(lines.join('\n')) !== meta.hash : null,
      symbols: req.index.symbols.filter((s) => s.file === file).map((s) => ({ ...brief(s), doc: s.doc || null, callers: (req.index.callers.get(s.id) || []).length, callees: req.index.calleesOf(s).length })).sort((a, b) => a.startLine - b.startLine),
      imports,
      importedBy,
      issues: req.index.issues.filter((i) => i.file === file),
      routes: (req.repo.routes || []).filter((x) => x.file === file),
    });
  });

  r.get('/repos/:id/search', withRepo, withIndex, (req, res) => {
    const q = String(req.query.q || '').trim();
    const type = String(req.query.type || 'all');
    if (!q) return res.json({ files: [], symbols: [], text: [] });
    const ql = q.toLowerCase();
    const files = type === 'all' || type === 'files' ? req.index.files.filter((f) => f.path.toLowerCase().includes(ql)).slice(0, 30).map((f) => ({ path: f.path, language: f.language, lines: f.lines })) : [];
    const symbols = type === 'all' || type === 'symbols'
      ? req.index.symbols.filter((s) => s.name.toLowerCase().includes(ql)).sort((a, b) => (a.name.toLowerCase() === ql ? -1 : 0) - (b.name.toLowerCase() === ql ? -1 : 0) || a.name.length - b.name.length).slice(0, 40).map(brief)
      : [];
    const text = [];
    if ((type === 'all' || type === 'text') && q.length >= 2) {
      for (const f of req.index.files) {
        if (text.length >= 60) break;
        const lines = svc.readLines(req.repo, f.path);
        if (!lines) continue;
        lines.forEach((l, i) => {
          if (text.length < 60 && l.toLowerCase().includes(ql)) text.push({ file: f.path, line: i + 1, excerpt: l.trim().slice(0, 160) });
        });
      }
    }
    res.json({ files, symbols, text });
  });

  r.get('/repos/:id/symbols/:symbolId', withRepo, withIndex, (req, res) => {
    const s = req.index.byId.get(req.params.symbolId);
    if (!s) return res.status(404).json({ error: 'Symbol not found (the repository may have been re-indexed).' });
    const lines = svc.readLines(req.repo, s.file) || [];
    res.json({
      symbol: { ...brief(s), doc: s.doc || null, params: s.params || [], className: s.className, heuristic: !!s.heuristic },
      code: lines.slice(s.startLine - 1, s.endLine).join('\n'),
      callers: (req.index.callers.get(s.id) || []).map(({ caller, call }) => ({ ...brief(caller), line: call.line })),
      callees: req.index.calleesOf(s).map(({ target, call }) => ({ ...brief(target), line: call.line })),
      external: [...new Set(s.calls.filter((c, i) => !req.index.resolved.get(`${s.id}:${i}`) && c.object).map((c) => `${c.object}.${c.name}`))].slice(0, 20),
      routes: (req.repo.routes || []).filter((x) => x.handlers.includes(s.name)),
    });
  });

  r.get('/repos/:id/source', withRepo, (req, res) => {
    const file = String(req.query.file || '');
    const abs = svc.safePath(req.repo, file);
    if (!abs) return res.status(400).json({ error: 'Invalid path' });
    const start = Math.max(1, Number(req.query.start) || 1);
    const end = Math.max(start, Number(req.query.end) || start);
    if (!fs.existsSync(abs)) return res.json({ file, status: 'deleted', message: 'This file no longer exists. Re-index to refresh.', lines: [], highlight: null });
    const lines = splitLines(fs.readFileSync(abs, 'utf8'));
    const { fileHash, rangeHash: expected } = req.query;
    let status = 'fresh';
    let message = 'Matches the indexed version.';
    let highlight = { start, end };
    if (fileHash && fileHash !== hash(lines.join('\n'))) {
      if (!expected || rangeHash(lines, start, end) === expected) {
        status = 'file-changed';
        message = 'The file changed since indexing, but the cited lines are identical.';
      } else {
        const len = end - start;
        let found = null;
        for (let s = 1; s + len <= lines.length; s++) if (rangeHash(lines, s, s + len) === expected) { found = s; break; }
        if (found) {
          status = 'shifted';
          highlight = { start: found, end: found + len };
          message = `The cited code moved to lines ${found}–${found + len}. Re-index to update citations.`;
        } else {
          status = 'changed';
          message = 'The cited lines changed since indexing. This evidence may be outdated.';
        }
      }
    }
    const from = Math.max(1, highlight.start - 10);
    const to = Math.min(lines.length, highlight.end + 10);
    res.json({ file, status, message, totalLines: lines.length, highlight, lines: lines.slice(from - 1, to).map((text, i) => ({ n: from + i, text })) });
  });

  r.get('/repos/:id/graph/modules', withRepo, withIndex, (req, res) => {
    res.json(moduleGraph(req.index, { level: req.query.level === 'folder' ? 'folder' : 'file', limit: Math.min(Number(req.query.limit) || 60, 150) }));
  });

  r.get('/repos/:id/graph/calls/:symbolId', withRepo, withIndex, (req, res) => {
    const g = callGraph(req.index, req.params.symbolId, Math.min(Number(req.query.depth) || 2, 4));
    if (!g) return res.status(404).json({ error: 'Symbol not found' });
    res.json(g);
  });

  r.get('/repos/:id/architecture', withRepo, withIndex, (req, res) => {
    const { mermaid, graph } = architectureMermaid(req.index);
    res.json({ mermaid, graph, entryPoints: req.repo.entryPoints || [], routes: req.repo.routes || [] });
  });

  r.get('/repos/:id/overview', withRepo, withIndex, (req, res) => {
    const sev = {};
    for (const i of req.index.issues) sev[i.severity] = (sev[i.severity] || 0) + 1;
    res.json({
      repo: req.repo,
      complexity: complexityReport(req.index),
      issueCounts: sev,
      topFolders: moduleGraph(req.index, { level: 'folder', limit: 12 }).nodes.sort((a, b) => b.files - a.files),
    });
  });

  r.get('/repos/:id/issues', withRepo, withIndex, (req, res) => {
    let issues = [...req.index.issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.file.localeCompare(b.file));
    if (req.query.severity) issues = issues.filter((i) => i.severity === req.query.severity);
    res.json({ issues });
  });

  r.get('/repos/:id/onboarding', withRepo, withIndex, wrap(async (req, res) => {
    let markdown = onboardingMarkdown(req.index, req.index.issues);
    let engine = 'index';
    if (req.query.ai === '1') {
      const cfg = await svc.getAiConfig(req.user.id);
      if (!cfg) return res.status(400).json({ error: 'Configure an AI provider in Settings to generate an AI-written guide.' });
      const r2 = await chatComplete(cfg, { system: SYSTEM_PROMPT, messages: [{ role: 'user', content: `Rewrite this auto-generated onboarding guide into a friendly, well-structured guide for a new developer. Keep every file path, function name and fact exactly as given; do not add facts that are not in it.\n\n${markdown}` }], maxTokens: 2500 });
      markdown = r2.text;
      engine = cfg.model;
    }
    res.json({ markdown, engine });
  }));

  r.get('/repos/:id/export/:kind', withRepo, withIndex, wrap(async (req, res) => {
    const kind = req.params.kind;
    let body;
    let name;
    if (kind === 'architecture.md') {
      body = architectureReport(req.index, req.index.issues);
      name = `${req.repo.name}-architecture-report.md`;
    } else if (kind === 'onboarding.md') {
      body = onboardingMarkdown(req.index, req.index.issues);
      name = `${req.repo.name}-onboarding.md`;
    } else if (kind === 'diagram.mmd') {
      body = architectureMermaid(req.index).mermaid;
      name = `${req.repo.name}-architecture.mmd`;
    } else if (kind === 'index.json') {
      body = JSON.stringify({ repo: req.repo, files: req.index.files.map(({ imports, repoId, ...f }) => f), symbols: req.index.symbols.map(brief), issues: req.index.issues }, null, 2);
      name = `${req.repo.name}-index.json`;
    } else return res.status(404).json({ error: 'Unknown export' });
    await svc.logActivity(req.user.id, 'export', `Exported ${kind} for ${req.repo.name}`, req.repo.id);
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w.\-()]/g, '_')}"`);
    res.type(kind.endsWith('.json') ? 'application/json' : 'text/markdown').send(body);
  }));

  r.post('/repos/:id/explain', withRepo, withIndex, wrap(async (req, res) => {
    const { symbolId, file, startLine, endLine } = req.body || {};
    const s = symbolId ? req.index.byId.get(symbolId) : null;
    const f = s?.file || file;
    const a = s?.startLine || Number(startLine) || 1;
    const b = s?.endLine || Number(endLine) || a;
    const lines = svc.readLines(req.repo, f);
    if (!lines) return res.status(404).json({ error: 'File not found' });
    const code = lines.slice(a - 1, Math.min(b, a + 150)).join('\n');
    const cfg = await svc.getAiConfig(req.user.id);
    if (cfg) {
      const out = await explainWithAI(cfg, req.index, { file: f, startLine: a, endLine: b, code, symbolName: s?.name });
      return res.json({ engine: 'ai', model: out.model, content: out.content, latencyMs: out.latencyMs, source: { n: 1, file: f, startLine: a, endLine: b } });
    }
    const q = s ? `What does \`${s.name}\` do?` : `What is in ${f}?`;
    const msg = toMessage(answerQuestion(req.index, q));
    res.json({ engine: 'index', content: msg.content, sources: msg.sources, badge: msg.badge });
  }));

  return r;
}
