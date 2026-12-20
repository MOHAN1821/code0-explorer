// AI service: provider-agnostic chat completion + retrieval of real repository context with numbered sources.
import { answerQuestion } from './answerEngine.js';
import { SEVERITY_ORDER } from './analysis.js';

export const PROVIDER_PRESETS = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', kind: 'openai' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', kind: 'anthropic' },
  gemini: { label: 'Google Gemini (OpenAI-compatible)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash', kind: 'openai' },
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', kind: 'openai' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', kind: 'openai' },
  ollama: { label: 'Ollama (local, no key)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', kind: 'openai', noKey: true },
  custom: { label: 'Custom OpenAI-compatible', baseUrl: '', model: '', kind: 'openai' },
};

export function resolveAiConfig(userAi = {}, serverAi = {}) {
  const provider = userAi.provider && userAi.provider !== 'none' ? userAi.provider : serverAi.provider;
  if (!provider || provider === 'none' || !PROVIDER_PRESETS[provider]) return null;
  const preset = PROVIDER_PRESETS[provider];
  const apiKey = (userAi.provider === provider ? userAi.apiKey : '') || serverAi.apiKey || '';
  if (!apiKey && !preset.noKey) return null;
  return {
    provider,
    kind: preset.kind,
    baseUrl: ((userAi.provider === provider && userAi.baseUrl) || serverAi.baseUrl || preset.baseUrl).replace(/\/$/, ''),
    model: (userAi.provider === provider && userAi.model) || serverAi.model || preset.model,
    apiKey,
  };
}

async function withTimeout(fn, ms = 90000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fn(ctrl.signal);
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`AI provider timed out after ${ms / 1000}s`);
    if (e.cause?.code === 'ECONNREFUSED') throw new Error('Could not connect to the AI provider (connection refused). Is the base URL correct and the service running?');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function chatComplete(cfg, { system, messages, maxTokens = 1800, temperature = 0.1 }) {
  const started = Date.now();
  if (cfg.kind === 'anthropic') {
    const data = await withTimeout(async (signal) => {
      const res = await fetch(`${cfg.baseUrl}/messages`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, temperature, system, messages }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Anthropic error ${res.status}: ${j.error?.message || res.statusText}`);
      return j;
    });
    return { text: (data.content || []).map((c) => c.text || '').join(''), usage: data.usage, latencyMs: Date.now() - started };
  }
  const data = await withTimeout(async (signal) => {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
      body: JSON.stringify({ model: cfg.model, temperature, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, ...messages] }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`AI provider error ${res.status}: ${j.error?.message || j.message || res.statusText}`);
    return j;
  });
  return { text: data.choices?.[0]?.message?.content || '', usage: data.usage, latencyMs: Date.now() - started };
}

export async function testConnection(cfg) {
  const r = await chatComplete(cfg, { system: 'Reply with the single word: pong', messages: [{ role: 'user', content: 'ping' }], maxTokens: 10 });
  return { ok: true, reply: r.text.trim().slice(0, 40), latencyMs: r.latencyMs, model: cfg.model };
}

// ---------- retrieval ----------

const MAX_BLOCKS = 14;
const MAX_CHARS = 28000;

export function buildContext(index, question, readLines) {
  const retrieval = answerQuestion(index, question);
  const cites = [];
  for (const c of retrieval.claims) cites.push(...c.citations);
  for (const s of retrieval.suggestions || []) cites.push(s.citation);

  // expand single-line call-site citations to the enclosing function so the model sees real code
  const expanded = cites.map((c) => {
    if (c.startLine === c.endLine) {
      const sym = index.symbols.find((s) => s.file === c.file && s.startLine <= c.startLine && s.endLine >= c.endLine && s.kind !== 'class');
      if (sym && sym.endLine - sym.startLine < 80) return { ...index.symCite(sym), label: sym.name };
      return { ...c, startLine: Math.max(1, c.startLine - 6), endLine: c.endLine + 6, label: null };
    }
    const sym = index.symbols.find((s) => s.file === c.file && s.startLine === c.startLine);
    return { ...c, label: sym?.name || null };
  });

  const blocks = [];
  let chars = 0;
  for (const c of expanded) {
    if (blocks.length >= MAX_BLOCKS) break;
    if (blocks.some((b) => b.file === c.file && b.startLine <= c.startLine && b.endLine >= c.endLine)) continue;
    const lines = readLines(c.file);
    if (!lines) continue;
    const start = Math.max(1, c.startLine);
    const end = Math.min(lines.length, c.endLine, start + 79);
    const code = lines.slice(start - 1, end).map((l, i) => `${String(start + i).padStart(4)}| ${l}`).join('\n');
    if (chars + code.length > MAX_CHARS) break;
    chars += code.length;
    const file = index.fileByPath.get(c.file);
    blocks.push({ n: blocks.length + 1, file: c.file, startLine: start, endLine: end, rangeHash: end === c.endLine && start === c.startLine ? c.rangeHash : null, fileHash: file?.hash || null, label: c.label, language: file?.language || '', code });
  }
  return { blocks, retrieval };
}

export function repoOverview(index) {
  const r = index.repo;
  const folders = {};
  for (const f of index.files) {
    const d = f.path.includes('/') ? f.path.split('/').slice(0, 2).join('/') : '(root)';
    folders[d] = (folders[d] || 0) + 1;
  }
  const issues = [...(index.issues || [])].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]).slice(0, 12);
  return [
    `Repository: ${r.name} (${r.stats.files} files, ${r.stats.symbols} symbols, languages: ${Object.keys(r.stats.languages || {}).join(', ')})`,
    `Folders: ${Object.entries(folders).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([d, n]) => `${d} (${n})`).join(', ')}`,
    `Entry points: ${(r.entryPoints || []).slice(0, 8).map((e) => `${e.label} [${e.file}:${e.line}]`).join('; ') || 'none detected'}`,
    `HTTP routes: ${(r.routes || []).slice(0, 25).map((x) => `${x.method} ${x.fullPath} -> ${x.handlers.join(' -> ') || 'inline'}`).join('; ') || 'none detected'}`,
    `Dependencies: ${(r.dependencies || []).slice(0, 25).map((d) => d.name).join(', ') || 'none declared'}`,
    issues.length ? `Static-analysis findings: ${issues.map((i) => `${i.severity} ${i.rule} at ${i.file}:${i.line}`).join('; ')}` : 'Static-analysis findings: none',
  ].join('\n');
}

export const SYSTEM_PROMPT = `You are Code0 Explorer, an assistant that explains a software repository using ONLY the context provided to you.
Rules:
1. Every factual statement about the code must cite one or more numbered context blocks, like [2] or [1][4].
2. Write identifiers (functions, classes, files, routes) exactly as they appear, in backticks.
3. If the context does not contain the answer, say "Not found in the indexed code" and state what is missing. Never invent file names, functions, libraries or behaviour.
4. When you infer something that is not literally in the code, start that sentence with "Likely".
5. Be concise and structured: short intro, then markdown bullets or numbered steps. For execution flows, use numbered steps in call order.`;

export async function askAI(cfg, index, question, { history = [], readLines }) {
  const { blocks, retrieval } = buildContext(index, question, readLines);
  const context = blocks.map((b) => `[${b.n}] ${b.file}:${b.startLine}-${b.endLine}${b.label ? ` (${b.label})` : ''}\n\`\`\`${b.language.toLowerCase()}\n${b.code}\n\`\`\``).join('\n\n');
  const user = `Repository overview (from the index):\n${repoOverview(index)}\n\nContext blocks:\n${context || '(no matching code was retrieved for this question)'}\n\nQuestion: ${question}`;
  const messages = [...history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })), { role: 'user', content: user }];
  const r = await chatComplete(cfg, { system: SYSTEM_PROMPT, messages });
  const used = new Set([...r.text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  const sources = blocks.map(({ code, ...b }) => ({ ...b, used: used.has(b.n) }));
  const snippets = Object.fromEntries(blocks.map((b) => [b.n, b.code]));
  return { content: r.text, sources, snippets, latencyMs: r.latencyMs, usage: r.usage, model: cfg.model, provider: cfg.provider, intent: retrieval.intent, contextBlocks: blocks.length };
}

export async function explainWithAI(cfg, index, { file, startLine, endLine, code, symbolName }) {
  const sym = symbolName ? ` (${symbolName})` : '';
  const callers = symbolName ? (index.byName.get(symbolName.toLowerCase()) || []).flatMap((s) => (index.callers.get(s.id) || []).map(({ caller }) => caller.name)).slice(0, 8) : [];
  const callees = symbolName ? (index.byName.get(symbolName.toLowerCase()) || []).flatMap((s) => index.calleesOf(s).map(({ target }) => target.name)).slice(0, 8) : [];
  const user = `Explain this code from ${file}:${startLine}-${endLine}${sym}.\nKnown callers: ${callers.join(', ') || 'none found'}. Known callees: ${callees.join(', ') || 'none found'}.\n\n[1] ${file}:${startLine}-${endLine}\n\`\`\`\n${code}\n\`\`\`\n\nCover: purpose, inputs/outputs, side effects, error handling, and anything risky. Cite [1].`;
  const r = await chatComplete(cfg, { system: SYSTEM_PROMPT, messages: [{ role: 'user', content: user }], maxTokens: 900 });
  return { content: r.text, latencyMs: r.latencyMs, model: cfg.model };
}
