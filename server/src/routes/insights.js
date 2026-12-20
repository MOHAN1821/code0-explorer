// Dashboard + metrics + settings.
import { Router } from 'express';
import { wrap } from './auth.js';
import { config, encrypt, decrypt, mask } from '../config.js';
import { PROVIDER_PRESETS, resolveAiConfig, testConnection } from '../ai.js';
import { checkToken } from '../github.js';

const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

export function insightRoutes(svc) {
  const r = Router();
  const { col } = svc;

  r.get('/dashboard', wrap(async (req, res) => {
    const uid = req.user.id;
    const [repos, msgs, activities, runs, verifs] = await Promise.all([
      col('repos').find({ ownerId: uid }),
      col('messages').find({ userId: uid, role: 'assistant' }),
      col('activities').find({ userId: uid }, { sort: { createdAt: -1 }, limit: 15 }),
      col('indexRuns').find({ ownerId: uid }, { sort: { startedAt: -1 }, limit: 10 }),
      col('verifications').find({ userId: uid }),
    ]);
    const ready = repos.filter((x) => x.stats);
    const languages = {};
    const linesByLanguage = {};
    for (const x of ready) {
      for (const [l, n] of Object.entries(x.stats.languages || {})) languages[l] = (languages[l] || 0) + n;
      for (const [l, n] of Object.entries(x.stats.linesByLanguage || {})) linesByLanguage[l] = (linesByLanguage[l] || 0) + n;
    }
    const trustLevels = {};
    for (const m of msgs) trustLevels[m.trust?.level || 'n/a'] = (trustLevels[m.trust?.level || 'n/a'] || 0) + 1;
    const days = [...Array(14)].map((_, i) => new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10));
    res.json({
      totals: {
        repositories: repos.length,
        files: ready.reduce((n, x) => n + x.stats.files, 0),
        linesOfCode: ready.reduce((n, x) => n + (x.stats.codeLines || 0), 0),
        symbols: ready.reduce((n, x) => n + x.stats.symbols, 0),
        languages: Object.keys(languages).length,
        queries: msgs.length,
        aiQueries: msgs.filter((m) => m.engine === 'ai').length,
        verifications: verifs.length,
        issues: ready.reduce((n, x) => n + (x.stats.issues || 0), 0),
        avgResponseMs: avg(msgs.map((m) => m.latencyMs || 0)),
      },
      languages,
      linesByLanguage,
      trustLevels,
      queriesByDay: days.map((d) => ({ day: d.slice(5), queries: msgs.filter((m) => m.createdAt.startsWith(d)).length })),
      activities,
      recentRuns: runs.map((x) => ({ ...x, repoName: repos.find((y) => y.id === x.repoId)?.name })),
      repos: repos
        .sort((a, b) => ((a.indexedAt || a.createdAt) < (b.indexedAt || b.createdAt) ? 1 : -1))
        .slice(0, 6)
        .map((x) => ({ id: x.id, name: x.name, source: x.source, status: x.status, indexedAt: x.indexedAt, stats: x.stats, github: x.github ? { fullName: x.github.fullName } : null })),
      aiConfigured: !!(await svc.getAiConfig(uid)),
    });
  }));

  r.get('/metrics', wrap(async (req, res) => {
    const uid = req.user.id;
    const repoId = req.query.repoId ? String(req.query.repoId) : null;
    const rf = repoId ? { repoId } : {};
    const repos = (await col('repos').find({ ownerId: uid })).filter((x) => !repoId || x.id === repoId);
    const [runs, msgs, probes] = await Promise.all([
      col('indexRuns').find({ ownerId: uid, ...rf }, { sort: { startedAt: 1 } }),
      col('messages').find({ userId: uid, role: 'assistant', ...rf }, { sort: { createdAt: 1 } }),
      col('probes').find({ userId: uid, ...rf }, { sort: { createdAt: -1 }, limit: 10 }),
    ]);
    const ready = repos.filter((x) => x.stats);
    const lang = {};
    const langLines = {};
    for (const x of ready) {
      for (const [l, n] of Object.entries(x.stats.languages || {})) lang[l] = (lang[l] || 0) + n;
      for (const [l, n] of Object.entries(x.stats.linesByLanguage || {})) langLines[l] = (langLines[l] || 0) + n;
    }
    const engines = {};
    const intents = {};
    const trust = {};
    for (const m of msgs) {
      engines[m.engine] = (engines[m.engine] || 0) + 1;
      intents[m.intent || 'other'] = (intents[m.intent || 'other'] || 0) + 1;
      trust[m.trust?.level || 'n/a'] = (trust[m.trust?.level || 'n/a'] || 0) + 1;
    }
    const success = runs.filter((x) => x.status === 'success');
    res.json({
      indexing: {
        runs: runs.length,
        failed: runs.filter((x) => x.status === 'failed').length,
        avgDurationMs: avg(success.map((x) => x.durationMs)),
        avgIndexMs: avg(success.map((x) => x.indexDurationMs || 0)),
        series: success.slice(-30).map((x) => ({ at: x.finishedAt, repo: repos.find((y) => y.id === x.repoId)?.name || '—', durationMs: x.durationMs, files: x.stats?.files || 0, symbols: x.stats?.symbols || 0 })),
      },
      files: {
        total: ready.reduce((n, x) => n + x.stats.files, 0),
        source: ready.reduce((n, x) => n + x.stats.sourceFiles, 0),
        tests: ready.reduce((n, x) => n + (x.stats.testFiles || 0), 0),
        lines: ready.reduce((n, x) => n + (x.stats.totalLines || 0), 0),
        byLanguage: Object.entries(lang).map(([language, files]) => ({ language, files, lines: langLines[language] || 0 })).sort((a, b) => b.files - a.files),
      },
      queries: {
        total: msgs.length,
        engines,
        intents,
        trust,
        avgLatencyMs: avg(msgs.map((m) => m.latencyMs || 0)),
        avgAiLatencyMs: avg(msgs.filter((m) => m.engine === 'ai').map((m) => m.latencyMs || 0)),
        avgCoverage: msgs.length ? msgs.reduce((n, m) => n + (m.trust?.coverage || 0), 0) / msgs.length : null,
        latencySeries: msgs.slice(-40).map((m, i) => ({ i: i + 1, latencyMs: m.latencyMs, engine: m.engine })),
        history: [...msgs].reverse().slice(0, 25).map((m) => ({ id: m.id, at: m.createdAt, repo: repos.find((y) => y.id === m.repoId)?.name || '—', engine: m.engine, model: m.model, latencyMs: m.latencyMs, intent: m.intent, trust: m.trust?.level, coverage: m.trust?.coverage, preview: m.content.slice(0, 90), conversationId: m.conversationId })),
      },
      complexity: ready.map((x) => ({ repo: x.name, id: x.id, avg: x.stats.avgComplexity || 0, max: x.stats.maxComplexity || 0, functions: x.stats.functions ?? x.stats.symbols, issues: x.stats.issues || 0, codeLines: x.stats.codeLines || 0, files: x.stats.files })),
      probes: probes.map((p) => ({ at: p.createdAt, engine: p.engine, model: p.model, notFoundPrecision: p.notFoundPrecision, realAnswerRate: p.realAnswerRate })),
    });
  }));

  // ---- settings ----
  r.get('/settings', wrap(async (req, res) => {
    const s = await svc.getSettings(req.user.id);
    const key = decrypt(s.ai?.apiKeyEnc);
    const token = decrypt(s.github?.tokenEnc);
    res.json({
      ai: { provider: s.ai?.provider || 'none', baseUrl: s.ai?.baseUrl || '', model: s.ai?.model || '', hasKey: !!key, keyPreview: mask(key) },
      github: { hasToken: !!token, tokenPreview: mask(token), login: s.github?.login || null },
      serverDefaults: { ai: config.ai.provider !== 'none' ? { provider: config.ai.provider, model: config.ai.model || PROVIDER_PRESETS[config.ai.provider]?.model } : null, github: !!config.githubToken },
      effectiveAi: (() => {
        const c = resolveAiConfig({ ...(s.ai || {}), apiKey: key }, config.ai);
        return c ? { provider: c.provider, model: c.model, baseUrl: c.baseUrl } : null;
      })(),
      presets: PROVIDER_PRESETS,
    });
  }));

  r.put('/settings', wrap(async (req, res) => {
    const s = await svc.getSettings(req.user.id);
    const next = { userId: req.user.id, ai: { ...(s.ai || {}) }, github: { ...(s.github || {}) } };
    const ai = req.body?.ai;
    if (ai) {
      if (ai.provider !== undefined) {
        if (ai.provider !== 'none' && !PROVIDER_PRESETS[ai.provider]) return res.status(400).json({ error: 'Unknown AI provider' });
        next.ai.provider = ai.provider;
      }
      if (ai.baseUrl !== undefined) next.ai.baseUrl = String(ai.baseUrl).trim();
      if (ai.model !== undefined) next.ai.model = String(ai.model).trim();
      if (ai.apiKey === null) next.ai.apiKeyEnc = null;
      else if (typeof ai.apiKey === 'string' && ai.apiKey.trim()) next.ai.apiKeyEnc = encrypt(ai.apiKey.trim());
    }
    const gh = req.body?.github;
    if (gh) {
      if (gh.token === null) Object.assign(next.github, { tokenEnc: null, login: null });
      else if (typeof gh.token === 'string' && gh.token.trim()) {
        next.github.tokenEnc = encrypt(gh.token.trim());
        next.github.login = null;
      }
    }
    const existing = await col('settings').findOne({ userId: req.user.id });
    if (existing) await col('settings').updateOne({ userId: req.user.id }, next);
    else await col('settings').insertOne(next);
    await svc.logActivity(req.user.id, 'settings', 'Updated settings');
    res.json({ ok: true });
  }));

  r.post('/settings/test-ai', wrap(async (req, res) => {
    const cfg = await svc.getAiConfig(req.user.id);
    if (!cfg) return res.status(400).json({ error: 'No AI provider configured. Choose a provider and save an API key first.' });
    try {
      res.json(await testConnection(cfg));
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  }));

  r.post('/settings/test-github', wrap(async (req, res) => {
    const token = await svc.getGithubToken(req.user.id);
    if (!token) return res.status(400).json({ error: 'No GitHub token saved. Public repositories still work without one.' });
    try {
      const u = await checkToken(token);
      const s = await svc.getSettings(req.user.id);
      if (s.github?.tokenEnc) await col('settings').updateOne({ userId: req.user.id }, { github: { ...s.github, login: u.login } });
      res.json({ ok: true, ...u });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  }));

  r.get('/activities', wrap(async (req, res) => {
    res.json({ activities: await col('activities').find({ userId: req.user.id }, { sort: { createdAt: -1 }, limit: Math.min(Number(req.query.limit) || 50, 200) }) });
  }));

  return r;
}
