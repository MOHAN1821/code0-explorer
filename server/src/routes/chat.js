// Ask the Code: conversations with grounded answers (AI provider when configured, otherwise the index engine).
import { Router } from 'express';
import crypto from 'node:crypto';
import { wrap } from './auth.js';
import { answerQuestion, toMessage } from '../answerEngine.js';
import { askAI } from '../ai.js';
import { verifyText } from '../verify.js';

export function chatRoutes(svc) {
  const r = Router();
  const { col } = svc;

  async function getConv(userId, id) {
    const c = await col('conversations').findOne({ id });
    return c && c.userId === userId ? c : null;
  }

  r.get('/conversations', wrap(async (req, res) => {
    const filter = { userId: req.user.id };
    if (req.query.repoId) filter.repoId = String(req.query.repoId);
    const convs = await col('conversations').find(filter, { sort: { updatedAt: -1 }, limit: 100 });
    const q = String(req.query.q || '').toLowerCase();
    res.json({ conversations: q ? convs.filter((c) => c.title.toLowerCase().includes(q)) : convs });
  }));

  r.post('/conversations', wrap(async (req, res) => {
    const repo = await svc.getRepo(req.user.id, String(req.body?.repoId || ''));
    if (!repo) return res.status(400).json({ error: 'Choose a repository first.' });
    const now = new Date().toISOString();
    const conv = { id: crypto.randomUUID(), userId: req.user.id, repoId: repo.id, repoName: repo.name, title: String(req.body?.title || '').trim() || 'New conversation', messageCount: 0, createdAt: now, updatedAt: now };
    await col('conversations').insertOne(conv);
    res.status(201).json({ conversation: conv });
  }));

  r.get('/conversations/:id', wrap(async (req, res) => {
    const conv = await getConv(req.user.id, req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const messages = await col('messages').find({ conversationId: conv.id }, { sort: { createdAt: 1 } });
    res.json({ conversation: conv, messages });
  }));

  r.patch('/conversations/:id', wrap(async (req, res) => {
    const conv = await getConv(req.user.id, req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const title = String(req.body?.title || '').trim().slice(0, 120);
    if (!title) return res.status(400).json({ error: 'Title cannot be empty.' });
    await col('conversations').updateOne({ id: conv.id }, { title });
    res.json({ conversation: { ...conv, title } });
  }));

  r.delete('/conversations/:id', wrap(async (req, res) => {
    const conv = await getConv(req.user.id, req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    await col('messages').deleteMany({ conversationId: conv.id });
    await col('conversations').deleteMany({ id: conv.id });
    res.json({ ok: true });
  }));

  r.post('/conversations/:id/messages', wrap(async (req, res) => {
    const conv = await getConv(req.user.id, req.params.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: 'Type a question.' });
    if (content.length > 2000) return res.status(400).json({ error: 'Questions are limited to 2000 characters.' });
    const repo = await svc.getRepo(req.user.id, conv.repoId);
    if (!repo) return res.status(404).json({ error: 'The repository for this conversation was removed.' });
    if (!repo.indexedAt) return res.status(409).json({ error: 'This repository is still indexing.' });
    const index = await svc.loadIndex(repo);
    const history = await col('messages').find({ conversationId: conv.id }, { sort: { createdAt: 1 } });

    const userMsg = { id: crypto.randomUUID(), conversationId: conv.id, userId: req.user.id, repoId: repo.id, role: 'user', content, createdAt: new Date().toISOString() };
    await col('messages').insertOne(userMsg);

    const readLines = (f) => svc.readLines(repo, f);
    const cfg = req.body?.engine === 'index' ? null : await svc.getAiConfig(req.user.id);
    const started = Date.now();
    let out;
    let aiError = null;
    if (cfg) {
      try {
        const a = await askAI(cfg, index, content, { history, readLines });
        out = { content: a.content, sources: a.sources, snippets: a.snippets, engine: 'ai', model: a.model, provider: a.provider, intent: a.intent, latencyMs: a.latencyMs, contextBlocks: a.contextBlocks };
      } catch (e) {
        aiError = e.message;
      }
    }
    if (!out) {
      const m = toMessage(answerQuestion(index, content));
      const snippets = Object.fromEntries(m.sources.map((s) => [s.n, (readLines(s.file) || []).slice(s.startLine - 1, s.endLine).join('\n')]));
      out = { content: m.content, sources: m.sources.map((s) => ({ ...s, used: true })), snippets, engine: 'index', model: 'Code0 index engine', intent: m.intent, latencyMs: Date.now() - started, badge: m.badge };
    }
    const trust = verifyText(index, out.content, { sources: out.sources, snippets: out.snippets });
    const assistant = {
      id: crypto.randomUUID(),
      conversationId: conv.id,
      userId: req.user.id,
      repoId: repo.id,
      role: 'assistant',
      content: out.content,
      sources: out.sources,
      engine: out.engine,
      model: out.model,
      provider: out.provider || null,
      intent: out.intent,
      badge: out.badge || null,
      latencyMs: out.latencyMs,
      contextBlocks: out.contextBlocks ?? out.sources.length,
      aiError,
      trust: { level: trust.level, coverage: trust.coverage, counts: trust.counts, warnings: trust.warnings, unknownIdentifiers: trust.unknownIdentifiers, sentences: trust.sentences },
      createdAt: new Date().toISOString(),
    };
    await col('messages').insertOne(assistant);
    const title = conv.messageCount === 0 && conv.title === 'New conversation' ? content.slice(0, 70) : conv.title;
    await col('conversations').updateOne({ id: conv.id }, { title, updatedAt: assistant.createdAt, messageCount: (conv.messageCount || 0) + 2 });
    await svc.logActivity(req.user.id, 'query', `Asked “${content.slice(0, 60)}” about ${repo.name}`, repo.id, { engine: out.engine, trust: trust.level });
    res.json({ userMessage: userMsg, message: assistant, conversation: { ...conv, title } });
  }));

  return r;
}
