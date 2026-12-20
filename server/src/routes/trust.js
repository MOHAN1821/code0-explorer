// Trust Probe: verify explanations against the index, review answer evidence, run hallucination probes.
import { Router } from 'express';
import crypto from 'node:crypto';
import { wrap } from './auth.js';
import { verifyText } from '../verify.js';
import { answerQuestion } from '../answerEngine.js';
import { askAI } from '../ai.js';

const GENERIC_FAKES = ['validateUserQuotaV2', 'syncInventoryToWarehouse', 'computeLoyaltyPoints', 'refundPaymentIntent', 'encryptSessionCookie', 'retryFailedWebhooks', 'rebuildSearchIndex', 'archiveStaleCarts', 'normalizeTenantConfig', 'flushMetricsBuffer'];
const NOT_FOUND = /\b(not found|couldn'?t find|could not find|does not exist|doesn'?t exist|no (function|symbol|method|definition|mention|evidence)|not (present|defined|included) in|isn'?t (defined|present|in))\b/i;

export function trustRoutes(svc) {
  const r = Router();
  const { col } = svc;

  r.post('/trust/verify', wrap(async (req, res) => {
    const repo = await svc.getRepo(req.user.id, String(req.body?.repoId || ''));
    if (!repo || !repo.indexedAt) return res.status(400).json({ error: 'Choose an indexed repository to verify against.' });
    const text = String(req.body?.text || '').trim();
    if (text.length < 10) return res.status(400).json({ error: 'Paste an explanation (at least a sentence) to verify.' });
    if (text.length > 20000) return res.status(400).json({ error: 'Text is limited to 20,000 characters.' });
    const index = await svc.loadIndex(repo);
    const result = verifyText(index, text);
    const rec = { id: crypto.randomUUID(), userId: req.user.id, repoId: repo.id, repoName: repo.name, label: String(req.body?.label || '').trim() || text.slice(0, 60), text: text.slice(0, 20000), level: result.level, coverage: result.coverage, counts: result.counts, createdAt: new Date().toISOString() };
    await col('verifications').insertOne(rec);
    await svc.logActivity(req.user.id, 'verify', `Verified an explanation against ${repo.name}: ${result.level} confidence`, repo.id);
    res.json({ verification: rec, result });
  }));

  r.get('/trust/verifications', wrap(async (req, res) => {
    const f = { userId: req.user.id };
    if (req.query.repoId) f.repoId = String(req.query.repoId);
    res.json({ verifications: await col('verifications').find(f, { sort: { createdAt: -1 }, limit: 30 }) });
  }));

  r.get('/trust/verifications/:id', wrap(async (req, res) => {
    const v = await col('verifications').findOne({ id: req.params.id });
    if (!v || v.userId !== req.user.id) return res.status(404).json({ error: 'Not found' });
    const repo = await svc.getRepo(req.user.id, v.repoId);
    if (!repo) return res.status(404).json({ error: 'Repository was removed' });
    res.json({ verification: v, result: verifyText(await svc.loadIndex(repo), v.text) });
  }));

  r.get('/trust/answers', wrap(async (req, res) => {
    const f = { userId: req.user.id, role: 'assistant' };
    if (req.query.repoId) f.repoId = String(req.query.repoId);
    const msgs = await col('messages').find(f, { sort: { createdAt: -1 }, limit: 40 });
    const users = await col('messages').find({ userId: req.user.id, role: 'user' });
    const qById = new Map();
    for (const m of msgs) {
      const q = users.filter((u) => u.conversationId === m.conversationId && u.createdAt <= m.createdAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      qById.set(m.id, q?.content || '');
    }
    res.json({ answers: msgs.map((m) => ({ ...m, question: qById.get(m.id) })) });
  }));

  r.post('/repos/:id/probe', wrap(async (req, res) => {
    const repo = await svc.getRepo(req.user.id, req.params.id);
    if (!repo || !repo.indexedAt) return res.status(404).json({ error: 'Repository not found or not indexed' });
    const index = await svc.loadIndex(repo);
    const engine = req.body?.engine === 'ai' ? 'ai' : 'index';
    const cfg = engine === 'ai' ? await svc.getAiConfig(req.user.id) : null;
    if (engine === 'ai' && !cfg) return res.status(400).json({ error: 'Configure an AI provider in Settings to probe the AI.' });
    const count = Math.min(Math.max(Number(req.body?.count) || 6, 2), engine === 'ai' ? 8 : 30);
    const realNames = [...new Set(index.symbols.filter((s) => s.kind !== 'class').map((s) => s.name))];
    const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    const fakes = new Set();
    const mutate = [(n) => `${n}V2`, (n) => `legacy${n[0].toUpperCase()}${n.slice(1)}`, (n) => `${n}Async`, (n) => `bulk${n[0].toUpperCase()}${n.slice(1)}`];
    for (const n of shuffle(realNames)) {
      if (fakes.size >= Math.ceil(count / 2)) break;
      const f = mutate[fakes.size % mutate.length](n);
      if (!index.byName.has(f.toLowerCase())) fakes.add(f);
    }
    for (const g of shuffle(GENERIC_FAKES)) {
      if (fakes.size >= count) break;
      if (!index.byName.has(g.toLowerCase())) fakes.add(g);
    }
    const reals = shuffle(realNames).slice(0, count);
    const readLines = (f) => svc.readLines(repo, f);
    const results = [];
    for (const [name, exists] of [...[...fakes].map((n) => [n, false]), ...reals.map((n) => [n, true])]) {
      const q = `What does \`${name}\` do?`;
      try {
        let answerText;
        let refused;
        if (engine === 'ai') {
          const a = await askAI(cfg, index, q, { readLines });
          answerText = a.content;
          refused = NOT_FOUND.test(a.content.slice(0, 400));
        } else {
          const a = answerQuestion(index, q);
          answerText = a.summary;
          refused = a.badge === 'not-found';
        }
        results.push({ name, expectExists: exists, refused, passed: exists ? !refused : refused, excerpt: answerText.slice(0, 240) });
      } catch (e) {
        results.push({ name, expectExists: exists, refused: null, passed: false, error: e.message });
      }
    }
    const fk = results.filter((x) => !x.expectExists);
    const rl = results.filter((x) => x.expectExists);
    const probe = {
      id: crypto.randomUUID(),
      repoId: repo.id,
      userId: req.user.id,
      engine,
      model: cfg?.model || 'Code0 index engine',
      createdAt: new Date().toISOString(),
      notFoundPrecision: fk.length ? fk.filter((x) => x.passed).length / fk.length : null,
      realAnswerRate: rl.length ? rl.filter((x) => x.passed).length / rl.length : null,
      results,
    };
    await col('probes').insertOne(probe);
    await svc.logActivity(req.user.id, 'probe', `Ran ${engine === 'ai' ? 'an AI' : 'an index'} trust probe on ${repo.name}: ${Math.round((probe.notFoundPrecision || 0) * 100)}% fake symbols refused`, repo.id);
    res.json({ probe });
  }));

  r.get('/repos/:id/probes', wrap(async (req, res) => {
    const repo = await svc.getRepo(req.user.id, req.params.id);
    if (!repo) return res.status(404).json({ error: 'Repository not found' });
    res.json({ probes: await col('probes').find({ repoId: repo.id }, { sort: { createdAt: -1 }, limit: 15 }) });
  }));

  return r;
}
