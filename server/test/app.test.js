import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { indexRepository } from '../src/indexer.js';
import { RepoIndex, answerQuestion, toMessage } from '../src/answerEngine.js';
import { verifyText } from '../src/verify.js';
import { parseGitHubUrl } from '../src/github.js';
import { createStore } from '../src/store.js';
import { createApp } from '../src/app.js';
import { SAMPLE_PATH } from '../src/config.js';

async function sampleIndex() {
  const r = await indexRepository(SAMPLE_PATH);
  const repo = { id: 'r1', name: 'shop-api', indexedAt: new Date().toISOString(), ...r };
  return new RepoIndex(repo, r.symbols.map((s) => ({ ...s, id: crypto.randomUUID() })), r.files, { issues: r.issues });
}

test('indexer: symbols, routes, entry points, complexity, deps, issues', async () => {
  const r = await indexRepository(SAMPLE_PATH);
  assert.ok(r.symbols.find((s) => s.name === 'createOrder' && s.complexity >= 1));
  assert.ok(r.routes.find((x) => x.method === 'POST' && x.fullPath === '/api/orders'));
  assert.ok(r.entryPoints.find((e) => e.kind === 'server'));
  assert.ok(r.dependencies.find((d) => d.name === 'express' && d.line > 0));
  assert.ok(r.issues.find((i) => i.rule === 'hardcoded-secret' && i.file === 'src/config/index.js'));
  assert.equal(r.stats.languages.JavaScript, 18);
});

test('indexer: heuristic parser handles Java and Go', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c0j-'));
  fs.writeFileSync(path.join(dir, 'App.java'), 'public class App {\n  public static void main(String[] args) {\n    run();\n  }\n  private static void run() {\n    if (true) { System.out.println("x"); }\n  }\n}\n');
  fs.writeFileSync(path.join(dir, 'main.go'), 'package main\n\nfunc Start(p int) error {\n\treturn listen(p)\n}\n');
  const r = await indexRepository(dir);
  const names = r.symbols.map((s) => s.name);
  assert.ok(names.includes('App') && names.includes('main') && names.includes('run') && names.includes('Start'));
  assert.ok(!names.includes('listen'), 'a return statement must not be mistaken for a function');
  assert.ok(r.entryPoints.some((e) => e.kind === 'main'));
});

test('engine: grounded explain, refusal, trace, onboarding', async () => {
  const idx = await sampleIndex();
  const a = answerQuestion(idx, 'What does createOrder do?');
  assert.equal(a.badge, 'grounded');
  assert.ok(a.claims.filter((c) => c.type === 'fact').every((c) => c.citations.length));
  assert.equal(answerQuestion(idx, 'What does `validateUserQuotaV2` do?').badge, 'not-found');
  const t = answerQuestion(idx, 'Trace POST /api/orders');
  assert.deepEqual(t.trace.slice(0, 3).map((x) => x.name), ['verifyToken', 'createOrderHandler', 'createOrder']);
  assert.equal(answerQuestion(idx, 'Generate onboarding documentation').intent, 'onboarding');
  assert.equal(answerQuestion(idx, 'Find bugs or suspicious code').intent, 'bugs');
  const m = toMessage(a);
  assert.ok(m.sources.length && /\[1\]/.test(m.content));
});

test('verify: flags invented identifiers, false relations and unsupported tech', async () => {
  const idx = await sampleIndex();
  const v = verifyText(idx, '`createOrder` calls `calculateTotal`.\nOrders are stored in PostgreSQL via `OrderModel`.\nverifyToken is called by loginUser.');
  assert.equal(v.sentences[0].status, 'supported');
  assert.equal(v.sentences[1].status, 'unsupported');
  assert.equal(v.sentences[2].status, 'unsupported');
  assert.ok(v.unknownIdentifiers.includes('OrderModel'));
  assert.notEqual(v.level, 'high');
  const good = toMessage(answerQuestion(idx, 'What does createOrder do?'));
  assert.equal(verifyText(idx, good.content, { sources: good.sources }).level, 'high');
});

test('github: URL parsing', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/expressjs/express'), { owner: 'expressjs', repo: 'express', ref: null });
  assert.deepEqual(parseGitHubUrl('github.com/a/b.git'), { owner: 'a', repo: 'b', ref: null });
  assert.deepEqual(parseGitHubUrl('https://github.com/a/b/tree/dev'), { owner: 'a', repo: 'b', ref: 'dev' });
  assert.deepEqual(parseGitHubUrl('a/b'), { owner: 'a', repo: 'b', ref: null });
  assert.equal(parseGitHubUrl('not a url'), null);
});

test('API: auth, indexing job, chat, trust, metrics, isolation between users', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c0api-'));
  const store = await createStore({ useMongo: false, dataFile: path.join(tmp, 'store.json') });
  const server = createApp(store).app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.equal((await call('GET', '/repos')).status, 401);
    assert.equal((await call('POST', '/auth/register', { email: 'bad', password: 'x' })).status, 400);
    const { body: reg } = await call('POST', '/auth/register', { email: 'u@x.io', password: 'password1', name: 'U' });
    const tok = reg.token;
    assert.equal((await call('POST', '/auth/login', { email: 'u@x.io', password: 'wrong' })).status, 401);

    const { body: started } = await call('POST', '/repos/sample', null, tok);
    let job;
    for (let i = 0; i < 50; i++) {
      job = (await call('GET', `/jobs/${started.job.id}`, null, tok)).body.job;
      if (job.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(job.status, 'done');
    const repoId = started.repo.id;

    const { body: conv } = await call('POST', '/conversations', { repoId }, tok);
    const { body: msg } = await call('POST', `/conversations/${conv.conversation.id}/messages`, { content: 'Where is the application entry point?' }, tok);
    assert.equal(msg.message.engine, 'index');
    assert.ok(msg.message.sources.length > 0);
    assert.ok(['high', 'medium'].includes(msg.message.trust.level));

    const { body: ver } = await call('POST', '/trust/verify', { repoId, text: 'createOrder calls refundPayment.' }, tok);
    assert.equal(ver.result.sentences[0].status, 'unsupported');

    const { body: probe } = await call('POST', `/repos/${repoId}/probe`, { count: 4 }, tok);
    assert.equal(probe.probe.notFoundPrecision, 1);

    const { body: dash } = await call('GET', '/dashboard', null, tok);
    assert.equal(dash.totals.repositories, 1);
    assert.equal(dash.totals.queries, 1);

    const bad = await call('GET', `/repos/${repoId}/source?file=../../../etc/passwd`, null, tok);
    assert.equal(bad.status, 400);

    // another user cannot see this repository
    const other = (await call('POST', '/auth/register', { email: 'o@x.io', password: 'password1' })).body.token;
    assert.equal((await call('GET', `/repos/${repoId}`, null, other)).status, 404);
    assert.equal((await call('GET', '/repos', null, other)).body.repos.length, 0);

    // settings never return raw keys
    await call('PUT', '/settings', { ai: { provider: 'openai', apiKey: 'sk-secret-123456789' } }, tok);
    const { body: st } = await call('GET', '/settings', null, tok);
    assert.equal(st.ai.hasKey, true);
    assert.ok(!JSON.stringify(st).includes('sk-secret-123456789'));
  } finally {
    server.close();
  }
});
