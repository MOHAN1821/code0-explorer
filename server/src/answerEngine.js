// Grounded answer engine. Turns a question into a set of claims; every factual claim carries
// citations (file, line range, content hash) taken from the index. Claims that are reasoning,
// not read from code, are marked as inferences. If the subject isn't in the index → Not found.
import crypto from 'node:crypto';
import { moduleGraph, onboardingMarkdown, SEVERITY_ORDER } from './analysis.js';

const STOP = new Set(('a an the is are was were be been do does did how what where which who whom why when this that these those ' +
  'of in on at to for from by with about into over and or not it its i me my we our you your can could should would will ' +
  'there here code repo repository project file files function functions method class work works handle handled handles ' +
  'used use using get gets show tell explain describe find list give please happen happens').split(' '));

const id = () => crypto.randomUUID();

const PY_STDLIB = new Set('os sys json re math time datetime collections typing pathlib logging subprocess itertools functools random csv argparse unittest abc dataclasses enum io shutil glob hashlib uuid copy asyncio threading pickle tempfile traceback string struct base64 urllib http socket sqlite3 statistics decimal fractions contextlib operator inspect warnings textwrap pprint queue signal platform getpass secrets zipfile gzip'.split(' '));

const SYNONYMS = {
  authent: ['auth', 'token', 'login', 'jwt', 'password', 'session', 'verify', 'credential'],
  authori: ['auth', 'role', 'permission', 'guard', 'forbidden'],
  login: ['auth', 'token', 'password', 'credential'],
  databas: ['repository', 'db', 'model', 'query', 'save', 'find'],
  persist: ['repository', 'save', 'store'],
  config: ['config', 'env', 'setting'],
  payment: ['payment', 'price', 'total', 'checkout', 'order'],
  error: ['error', 'catch', 'throw', 'fail'],
  valid: ['valid', 'check', 'verify'],
  email: ['email', 'mail', 'notif'],
  log: ['log', 'logger'],
  test: ['test', 'spec'],
};

export function tokens(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./]/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function stem(w) {
  return w.replace(/(ing|ed|es|s)$/, '');
}

export function levenshtein(a, b) {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function similarity(a, b) {
  const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const ta = new Set(tokens(a).map(stem));
  const tb = new Set(tokens(b).map(stem));
  const overlap = [...ta].filter((t) => tb.has(t)).length / Math.max(ta.size, tb.size);
  return 0.6 * lev + 0.4 * overlap;
}

const lineLabel = (s, e) => (s === e ? `line ${s}` : `lines ${s}–${e}`);

export class RepoIndex {
  constructor(repo, symbols, files, { issues = [] } = {}) {
    this.repo = repo;
    this.issues = issues;
    this.symbols = symbols;
    this.files = files;
    this.fileByPath = new Map(files.map((f) => [f.path, f]));
    this.byName = new Map();
    for (const s of symbols) {
      const k = s.name.toLowerCase();
      if (!this.byName.has(k)) this.byName.set(k, []);
      this.byName.get(k).push(s);
    }
    this.byId = new Map(symbols.map((s) => [s.id, s]));
    this.buildCallGraph();
  }

  fileHash(file) {
    return this.fileByPath.get(file)?.hash || null;
  }

  cite(file, startLine, endLine, rangeHash) {
    return { file, startLine, endLine, rangeHash, fileHash: this.fileHash(file) };
  }

  symCite(s) {
    return this.cite(s.file, s.startLine, s.endLine, s.rangeHash);
  }

  callCite(s, c) {
    return this.cite(s.file, c.line, c.line, c.lineHash);
  }

  resolveCall(caller, call) {
    const candidates = this.byName.get(call.name.toLowerCase())?.filter((t) => t.name === call.name && t.kind !== 'class');
    if (!candidates?.length) return null;
    const imports = this.fileByPath.get(caller.file)?.imports || {};
    const importTarget = (call.object && imports[call.object]) || (!call.object && imports[call.name]);
    if (importTarget) {
      const hit = candidates.find((t) => t.file === importTarget);
      if (hit) return hit;
    }
    if (!call.object || call.object === 'this') {
      const same = candidates.find((t) => t.file === caller.file && t.id !== caller.id);
      if (same) return same;
    }
    if (call.object && call.object !== 'this') {
      const obj = call.object.toLowerCase();
      const byStem = candidates.find((t) => t.file.toLowerCase().split('/').pop().replace(/\.\w+$/, '') === obj);
      if (byStem) return byStem;
      if (imports[call.object]) return null; // imported from a library → external
    }
    return candidates.length === 1 && candidates[0].id !== caller.id ? candidates[0] : null;
  }

  buildCallGraph() {
    this.callers = new Map(); // targetId -> [{ caller, call }]
    this.resolved = new Map(); // `${callerId}:${idx}` -> target
    for (const s of this.symbols) {
      s.calls.forEach((c, i) => {
        const t = this.resolveCall(s, c);
        if (!t) return;
        this.resolved.set(`${s.id}:${i}`, t);
        if (!this.callers.has(t.id)) this.callers.set(t.id, []);
        this.callers.get(t.id).push({ caller: s, call: c });
      });
    }
  }

  calleesOf(s) {
    const out = [];
    const seen = new Set();
    s.calls.forEach((c, i) => {
      const t = this.resolved.get(`${s.id}:${i}`);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push({ target: t, call: c });
      }
    });
    return out;
  }

  routesForHandler(name) {
    return (this.repo.routes || []).filter((r) => r.handlers.includes(name));
  }
}

// ---------- question analysis ----------

function extractSubjects(question, index) {
  const known = [];
  const unknown = [];
  const seen = new Set();
  const add = (raw, strongIdentifier) => {
    const name = raw.replace(/\(\)$/, '').split('.').pop();
    if (!name || seen.has(name.toLowerCase()) || name.length < 3) return;
    seen.add(name.toLowerCase());
    const hits = index.byName.get(name.toLowerCase());
    if (hits) known.push({ name, symbols: hits });
    else if (strongIdentifier) unknown.push(name);
  };
  for (const m of question.matchAll(/`([^`]+)`/g)) add(m[1].trim(), true);
  const stripped = question.replace(/`[^`]+`/g, ' ');
  for (const m of stripped.matchAll(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\(\))?/g)) {
    const raw = m[0];
    const looksLikeCode = /[a-z][A-Z]/.test(raw) || raw.includes('_') || raw.endsWith('()') || raw.includes('.');
    if (!looksLikeCode && STOP.has(raw.toLowerCase())) continue;
    add(raw, looksLikeCode);
  }
  return { known, unknown };
}

function detectRoute(question, index) {
  const m = question.match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[\w\-/:{}.]*)/i) || question.match(/(\/[\w\-/:{}.]*\w)/);
  if (!m) return null;
  const method = m[2] ? m[1].toUpperCase() : null;
  const p = (m[2] || m[1]).replace(/\/$/, '') || '/';
  const routes = index.repo.routes || [];
  const exact = routes.filter((r) => r.fullPath.replace(/\/$/, '') === p && (!method || r.method === method));
  return { method, path: p, routes: exact };
}

// ---------- answer builders ----------

function fact(text, citations) {
  return { id: id(), type: 'fact', text, citations };
}
function inference(text) {
  return { id: id(), type: 'inference', text, citations: [] };
}
function note(text) {
  return { id: id(), type: 'note', text, citations: [] };
}

function explainSymbol(index, s, { multiple }) {
  const claims = [];
  const params = s.params?.length ? ` with parameters ${s.params.map((p) => `\`${p}\``).join(', ')}` : '';
  const owner = s.className ? ` of class \`${s.className}\`` : '';
  claims.push(fact(`${multiple ? '' : ''}\`${s.name}\` is a ${s.kind}${owner} defined in \`${s.file}\` (${lineLabel(s.startLine, s.endLine)})${params}.`, [index.symCite(s)]));
  if (s.doc) {
    claims.push(fact(`Its documentation says: “${s.doc}”`, [index.cite(s.file, s.docStart, s.docEnd, s.docHash)]));
  }
  for (const r of index.routesForHandler(s.name)) {
    const role = r.handlers[r.handlers.length - 1] === s.name ? 'It handles the HTTP route' : 'It runs as middleware on';
    claims.push(fact(`${role} \`${r.method} ${r.fullPath}\`.`, [index.cite(r.file, r.line, r.endLine, r.rangeHash)]));
  }
  const callees = index.calleesOf(s);
  if (callees.length) {
    const shown = callees.slice(0, 6);
    claims.push(
      fact(
        `It calls ${shown.map(({ target }) => `\`${target.name}\``).join(', ')}${callees.length > 6 ? ` and ${callees.length - 6} more` : ''} in this repository.`,
        shown.map(({ call }) => index.callCite(s, call)),
      ),
    );
  }
  const fileImports = index.fileByPath.get(s.file)?.imports || {};
  const isLibrary = (obj) => obj && fileImports[obj] && !index.fileByPath.has(fileImports[obj]);
  const external = s.calls.filter((c, i) => !index.resolved.get(`${s.id}:${i}`) && isLibrary(c.object));
  const extUnique = [...new Map(external.map((c) => [`${c.object}.${c.name}`, c])).values()].slice(0, 4);
  if (extUnique.length) {
    claims.push(fact(`It also calls into external libraries: ${extUnique.map((c) => `\`${c.object}.${c.name}\``).join(', ')}.`, extUnique.map((c) => index.callCite(s, c))));
  }
  const callers = index.callers.get(s.id) || [];
  if (callers.length) {
    const shown = callers.slice(0, 5);
    claims.push(
      fact(
        `It is called from ${shown.map(({ caller }) => `\`${caller.name}\` (${caller.file})`).join(', ')}${callers.length > 5 ? ` and ${callers.length - 5} other places` : ''}.`,
        shown.map(({ caller, call }) => index.callCite(caller, call)),
      ),
    );
  } else if (!index.routesForHandler(s.name).length) {
    claims.push(note(`No callers of \`${s.name}\` were found in the indexed files. It may be exported for use elsewhere, or be unused.`));
  }
  if (!s.doc) {
    const words = tokens(s.name).join(' ');
    claims.push(inference(`There's no documentation comment, so its purpose is inferred from its name and calls: it appears to handle “${words}”. Check the cited code to confirm.`));
  }
  return claims;
}

function answerExplain(index, subjects) {
  const claims = [];
  const subject = subjects[0];
  const syms = subject.symbols.slice(0, 3);
  if (subject.symbols.length > 1) {
    claims.push(fact(`There are ${subject.symbols.length} definitions named \`${subject.name}\`: ${subject.symbols.map((s) => `\`${s.file}\``).join(', ')}.`, subject.symbols.map((s) => index.symCite(s))));
  }
  for (const s of syms) claims.push(...explainSymbol(index, s, { multiple: syms.length > 1 }));
  return { intent: 'explain', summary: `Here's what the code shows about \`${subject.name}\`.`, claims };
}

function answerCallers(index, subject) {
  const claims = [];
  for (const s of subject.symbols) {
    const callers = index.callers.get(s.id) || [];
    for (const { caller, call } of callers) {
      claims.push(fact(`\`${caller.name}\` in \`${caller.file}\` calls \`${s.name}\` at line ${call.line}.`, [index.callCite(caller, call)]));
    }
    for (const r of index.routesForHandler(s.name)) {
      claims.push(fact(`\`${s.name}\` is registered as a handler for \`${r.method} ${r.fullPath}\`.`, [index.cite(r.file, r.line, r.endLine, r.rangeHash)]));
    }
  }
  if (!claims.length) {
    claims.push(fact(`\`${subject.name}\` is defined in \`${subject.symbols[0].file}\`.`, [index.symCite(subject.symbols[0])]));
    claims.push(note('No call sites were found in the indexed files. It may be called dynamically, from outside this repository, or not at all.'));
  }
  return { intent: 'callers', summary: `Places that call \`${subject.name}\`:`, claims };
}

function buildTrace(index, startSymbols, maxDepth = 4, maxSteps = 30) {
  const steps = [];
  const visit = (s, depth, via, path) => {
    if (steps.length >= maxSteps) return;
    steps.push({ depth, symbol: s, via });
    if (depth >= maxDepth) return;
    for (const { target, call } of index.calleesOf(s)) {
      if (path.has(target.id)) continue;
      visit(target, depth + 1, { caller: s, call }, new Set([...path, target.id]));
    }
  };
  for (const { symbol, via } of startSymbols) visit(symbol, 0, via, new Set([symbol.id]));
  return steps;
}

function traceToAnswer(index, steps, title, preClaims = []) {
  const claims = [...preClaims];
  const trace = [];
  steps.forEach((st, i) => {
    const s = st.symbol;
    const cites = [index.symCite(s)];
    let how = '';
    if (st.via?.call) {
      cites.unshift(index.callCite(st.via.caller, st.via.call));
      how = ` — called by \`${st.via.caller.name}\` at line ${st.via.call.line}`;
    } else if (st.via?.route) {
      how = ` — runs as ${st.via.position} for \`${st.via.route.method} ${st.via.route.fullPath}\``;
    }
    const doc = s.doc ? `: ${s.doc}` : '';
    const claim = fact(`Step ${i + 1}: \`${s.name}\` (${s.file})${how}${doc}`, cites);
    claims.push(claim);
    trace.push({ step: i + 1, depth: st.depth, name: s.name, file: s.file, startLine: s.startLine, endLine: s.endLine, claimId: claim.id, documented: !!s.doc });
  });
  return { intent: 'trace', summary: title, claims, trace };
}

function answerTraceRoute(index, route) {
  const r = route.routes[0];
  const pre = [fact(`\`${r.method} ${r.fullPath}\` is registered in \`${r.file}\` at line ${r.line} with handlers ${r.handlers.map((h) => `\`${h}\``).join(' → ')}.`, [index.cite(r.file, r.line, r.endLine, r.rangeHash)])];
  const starts = [];
  r.handlers.forEach((h, i) => {
    const cands = index.byName.get(h.toLowerCase()) || [];
    const sym = cands.find((s) => s.file === r.file && (!s.kind.includes('route') || s.startLine >= r.line)) || cands[0];
    if (sym) starts.push({ symbol: sym, via: { route: r, position: i === r.handlers.length - 1 ? 'the route handler' : 'middleware' } });
  });
  const steps = buildTrace(index, starts);
  const out = traceToAnswer(index, steps, `Execution flow for \`${r.method} ${r.fullPath}\`, in call order:`, pre);
  const unresolved = r.handlers.filter((h) => !index.byName.get(h.toLowerCase()));
  if (unresolved.length) out.claims.push(note(`Handlers not found as named functions in the index: ${unresolved.map((h) => `\`${h}\``).join(', ')}.`));
  return out;
}

function answerEntryPoints(index) {
  const eps = index.repo.entryPoints || [];
  const claims = eps.map((e) => fact(`${e.label} (\`${e.file}\`, line ${e.line}).`, [index.cite(e.file, e.line, e.endLine, e.rangeHash)]));
  const routes = index.repo.routes || [];
  if (routes.length) {
    const files = [...new Set(routes.map((r) => r.file))];
    claims.push(fact(`${routes.length} HTTP routes are registered across ${files.map((f) => `\`${f}\``).join(', ')}. Each one is an entry point for incoming requests.`, files.map((f) => {
      const r = routes.find((x) => x.file === f);
      return index.cite(r.file, r.line, r.endLine, r.rangeHash);
    })));
  }
  if (!claims.length) return null;
  return { intent: 'entry-points', summary: 'Entry points found in this repository:', claims };
}

function answerRoutes(index) {
  const routes = index.repo.routes || [];
  if (!routes.length) return null;
  const claims = routes.map((r) => {
    const cites = [index.cite(r.file, r.line, r.endLine, r.rangeHash)];
    const mount = r.mountedAt ? ` (mounted in \`${r.mountedAt.file}\`)` : '';
    return fact(`\`${r.method} ${r.fullPath}\` → ${r.handlers.map((h) => `\`${h}\``).join(' → ')}${mount}`, cites);
  });
  return { intent: 'routes', summary: `${routes.length} HTTP routes are registered:`, claims };
}

function groupOf(file) {
  const parts = file.split('/');
  if (parts.length === 1) return '(root)';
  return parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0];
}

function answerArchitecture(index) {
  const groups = new Map();
  for (const f of index.files) {
    if (f.language === 'Other') continue;
    const g = groupOf(f.path);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const claims = [];
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
  for (const [g, files] of sorted) {
    const syms = index.symbols.filter((s) => groupOf(s.file) === g);
    const examples = syms.slice(0, 3).map((s) => `\`${s.name}\``).join(', ');
    claims.push(fact(`\`${g}/\` holds ${files.length} file${files.length > 1 ? 's' : ''} defining ${syms.length} symbols${examples ? `, e.g. ${examples}` : ''}.`, files.slice(0, 4).map((f) => index.cite(f.path, 1, f.lines, f.hash))));
  }
  // dependencies between groups, proven by real call sites
  const edges = new Map();
  for (const s of index.symbols) {
    s.calls.forEach((c, i) => {
      const t = index.resolved.get(`${s.id}:${i}`);
      if (!t) return;
      const a = groupOf(s.file);
      const b = groupOf(t.file);
      if (a === b) return;
      const k = `${a} → ${b}`;
      if (!edges.has(k)) edges.set(k, { count: 0, example: { s, c, t } });
      edges.get(k).count++;
    });
  }
  const topEdges = [...edges.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 6);
  for (const [k, { count, example }] of topEdges) {
    claims.push(fact(`\`${k}\`: ${count} call${count > 1 ? 's' : ''}, e.g. \`${example.s.name}\` calls \`${example.t.name}\`.`, [index.callCite(example.s, example.c)]));
  }
  const names = [...groups.keys()].join(' ').toLowerCase();
  const layers = ['route', 'controller', 'service', 'repositor', 'model'].filter((l) => names.includes(l));
  if (layers.length >= 2) {
    claims.push(inference(`Taken together, the folder names and call directions suggest a layered design (${layers.map((l) => l.replace('repositor', 'repository')).join(' → ')}). This is an interpretation of the structure, not something stated in the code.`));
  }
  return { intent: 'architecture', summary: `Structure of ${index.repo.name}, from the index:`, claims };
}

function answerTopic(index, question) {
  let words = question.toLowerCase().match(/[a-z]+/g)?.filter((w) => !STOP.has(w) && w.length > 2).map(stem) || [];
  for (const w of [...words]) for (const [k, syn] of Object.entries(SYNONYMS)) if (w.startsWith(k)) words.push(...syn);
  words = [...new Set(words)];
  if (!words.length) return null;
  const scored = index.symbols
    .map((s) => {
      const nameT = tokens(s.name).map(stem);
      const docT = (s.doc || '').toLowerCase().match(/[a-z]+/g)?.map(stem) || [];
      const fileT = tokens(s.file).map(stem);
      let score = 0;
      for (const w of words) {
        if (nameT.includes(w)) score += 3;
        if (docT.includes(w)) score += 2;
        if (fileT.includes(w)) score += 1;
      }
      return { s, score };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const routeHits = (index.repo.routes || []).filter((r) => words.some((w) => r.fullPath.toLowerCase().includes(w))).slice(0, 4);
  if (!scored.length && !routeHits.length) return null;
  const claims = scored.map(({ s }) => fact(`\`${s.name}\` in \`${s.file}\`${s.doc ? `: ${s.doc}` : ` (${s.kind}, ${lineLabel(s.startLine, s.endLine)})`}`, [index.symCite(s)]));
  for (const r of routeHits) claims.push(fact(`Related route: \`${r.method} ${r.fullPath}\` → ${r.handlers.map((h) => `\`${h}\``).join(' → ')}.`, [index.cite(r.file, r.line, r.endLine, r.rangeHash)]));
  claims.push(note(`Ranked by matches on names, documentation and file paths for: ${[...new Set(words)].join(', ')}. Ask about any \`symbol\` for detail.`));
  return { intent: 'search', summary: 'The most relevant code I found:', claims };
}

function notFound(index, missing, question) {
  const target = missing || question;
  const suggestions = index.symbols
    .map((s) => ({ s, score: similarity(target, s.name) }))
    .sort((a, b) => b.score - a.score)
    .filter((x, i, arr) => arr.findIndex((y) => y.s.name === x.s.name) === i)
    .slice(0, 3)
    .filter((x) => x.score > 0.25)
    .map(({ s }) => ({ name: s.name, kind: s.kind, file: s.file, startLine: s.startLine, endLine: s.endLine, citation: index.symCite(s) }));
  const where = index.repo.git?.branch ? `branch \`${index.repo.git.branch}\`${index.repo.git.commit ? ` @ \`${index.repo.git.commit}\`` : ''}` : `index from ${new Date(index.repo.indexedAt).toLocaleString()}`;
  return {
    intent: 'not-found',
    summary: missing
      ? `I couldn't find \`${missing}\` in the ${index.repo.stats.files} indexed files of ${index.repo.name} (${where}). I won't guess what it does.`
      : `I couldn't find code related to that question in ${index.repo.name} (${where}). I won't guess.`,
    claims: [],
    suggestions,
  };
}

function answerDependencies(index) {
  const deps = index.repo.dependencies || [];
  const claims = [];
  const runtime = deps.filter((d) => !d.dev);
  const dev = deps.filter((d) => d.dev);
  for (const d of runtime.slice(0, 20)) claims.push(fact(`\`${d.name}\` ${d.version} (${d.ecosystem}) is a runtime dependency declared in \`${d.source}\`.`, [index.cite(d.source, d.line, d.line, d.rangeHash)]));
  if (dev.length) claims.push(fact(`${dev.length} development dependencies: ${dev.slice(0, 10).map((d) => `\`${d.name}\``).join(', ')}${dev.length > 10 ? '…' : ''}.`, dev.slice(0, 3).map((d) => index.cite(d.source, d.line, d.line, d.rangeHash))));
  const usage = new Map();
  for (const f of index.files) for (const [local, target] of Object.entries(f.imports || {})) {
    if (index.fileByPath.has(target) || String(target).startsWith('.')) continue;
    if (f.language === 'Python' && PY_STDLIB.has(String(target).split('.')[0])) continue;
    const pkg = String(target).startsWith('@') ? String(target).split('/').slice(0, 2).join('/') : String(target).split('/')[0];
    if (!usage.has(pkg)) usage.set(pkg, new Set());
    usage.get(pkg).add(f.path);
  }
  const top = [...usage.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 8);
  for (const [pkg, filesUsing] of top) {
    const f = [...filesUsing][0];
    const file = index.fileByPath.get(f);
    claims.push(fact(`\`${pkg}\` is imported by ${filesUsing.size} file(s), e.g. \`${f}\`.`, [index.cite(f, 1, file.lines, file.hash)]));
  }
  if (!claims.length) return null;
  return { intent: 'dependencies', summary: `${deps.length} declared dependencies${usage.size ? ` and ${usage.size} imported external modules` : ''}:`, claims };
}

function answerModules(index) {
  const g = moduleGraph(index, { level: 'folder', limit: 30 });
  if (!g.edges.length) return null;
  const claims = [];
  for (const e of g.edges.sort((a, b) => (b.count + (b.calls || 0)) - (a.count + (a.calls || 0))).slice(0, 12)) {
    const ex = index.files.find((f) => f.path.startsWith(e.source === '(root)' ? '' : `${e.source}/`) && Object.values(f.imports || {}).some((t) => String(t).startsWith(`${e.target}/`)));
    const cites = ex ? [index.cite(ex.path, 1, ex.lines, ex.hash)] : [];
    if (!cites.length) {
      const s = index.symbols.find((x) => x.file.startsWith(`${e.source}/`) && x.calls.some((c, i) => index.resolved.get(`${x.id}:${i}`)?.file.startsWith(`${e.target}/`)));
      if (s) {
        const ci = s.calls.findIndex((c, i) => index.resolved.get(`${s.id}:${i}`)?.file.startsWith(`${e.target}/`));
        cites.push(index.callCite(s, s.calls[ci]));
      }
    }
    claims.push(fact(`\`${e.source}/\` depends on \`${e.target}/\`${e.count ? ` (${e.count} import${e.count > 1 ? 's' : ''})` : ''}${e.calls ? ` (${e.calls} call${e.calls > 1 ? 's' : ''})` : ''}.`, cites));
  }
  const hubs = [...g.nodes].sort((a, b) => b.inDegree - a.inDegree).slice(0, 3).filter((n) => n.inDegree > 1);
  if (hubs.length) claims.push(inference(`The most depended-on modules are ${hubs.map((h) => `\`${h.label}\``).join(', ')}. Changes there have the widest impact.`));
  return { intent: 'modules', summary: 'How the modules depend on each other (from imports and resolved calls):', claims };
}

function answerBugs(index) {
  const issues = [...(index.issues || [])].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  if (!issues.length) {
    return { intent: 'bugs', summary: `The static checks found no suspicious patterns in ${index.repo.name}. This does not prove the code is bug-free; it only means none of the rule patterns matched.`, claims: [note('Rules checked: empty catch blocks, bare except, eval, hard-coded secrets, SQL string building, disabled TLS, loose equality, debug logging, TODO markers, very complex or very long functions.')] };
  }
  const claims = issues.slice(0, 15).map((i) => {
    const f = index.fileByPath.get(i.file);
    return fact(`**${i.severity}** · ${i.message} In \`${i.file}\` line ${i.line}: \`${i.excerpt.replace(/`/g, "'").slice(0, 90)}\``, [index.cite(i.file, i.line, i.line, null)]);
  });
  if (issues.length > 15) claims.push(note(`${issues.length - 15} more findings are listed on the repository's Issues tab.`));
  claims.push(note('These come from static pattern rules. Confirm each one in context. With an AI provider configured, ask again for a deeper review.'));
  return { intent: 'bugs', summary: `${issues.length} suspicious pattern(s) found by static analysis:`, claims };
}

function answerOnboarding(index) {
  return { intent: 'onboarding', summary: `Onboarding guide for ${index.repo.name}, generated from the index:`, claims: [], markdown: onboardingMarkdown(index, index.issues) };
}

// Convert an engine result into a chat message: markdown with [n] citation markers + numbered sources.
export function toMessage(answer) {
  const sources = [];
  const keyOf = (c) => `${c.file}:${c.startLine}-${c.endLine}`;
  const ref = (c) => {
    let i = sources.findIndex((s) => keyOf(s) === keyOf(c));
    if (i < 0) {
      sources.push({ ...c, n: sources.length + 1 });
      i = sources.length - 1;
    }
    return `[${i + 1}]`;
  };
  const lines = [answer.summary, ''];
  if (answer.markdown) lines.push(answer.markdown);
  const traceIds = new Set((answer.trace || []).map((t) => t.claimId));
  for (const c of answer.claims) {
    if (traceIds.has(c.id)) continue;
    const marks = c.citations.map(ref).join('');
    if (c.type === 'fact') lines.push(`- ${c.text}${marks ? ` ${marks}` : ''}`);
    else if (c.type === 'inference') lines.push(`- _(inferred, not read directly from code)_ ${c.text}`);
    else lines.push(`> ${c.text.replace(/\n/g, ' ')}`);
  }
  if (answer.trace) {
    lines.push('');
    const byId = new Map(answer.claims.map((c) => [c.id, c]));
    for (const t of answer.trace) {
      const c = byId.get(t.claimId);
      const marks = c.citations.map(ref).join('');
      lines.push(`${t.step}. ${t.depth ? `${'↳ '.repeat(Math.min(t.depth, 4))}` : ''}${c.text.replace(/^Step \d+: /, '')} ${marks}`);
    }
  }
  if (answer.suggestions?.length) {
    lines.push('', '**Closest matches that do exist:**');
    for (const sg of answer.suggestions) lines.push(`- \`${sg.name}\` (${sg.kind}) ${ref(sg.citation)}`);
  }
  return {
    content: lines.join('\n').replace(/\n{3,}/g, '\n\n'),
    sources,
    intent: answer.intent,
    badge: answer.badge,
    stats: answer.stats,
    suggestions: answer.suggestions || [],
  };
}

export function answerQuestion(index, question) {
  const q = question.trim();
  const lower = q.toLowerCase();
  const { known, unknown } = extractSubjects(q, index);
  const route = detectRoute(q, index);
  const wantsTrace = /\b(trace|flow|what happens|call chain|walk me through|step by step|execution)\b/.test(lower);
  const wantsCallers = /\b(who calls|callers?|called (from|by)|calls to|usages?|references?|where is .+ (used|called)|what uses)\b/.test(lower);
  const wantsEntry = /\b(entry ?points?|entrypoints?|where does .*(start|begin)|main function|bootstrap|how (do i|to) (run|start))\b/.test(lower);
  const wantsRoutes = /\b(routes?|endpoints?|apis?)\b/.test(lower);
  const wantsArch = /\b(architecture|structure|overview|modules?|layers?|organi[sz]ed|folders?|high[- ]level)\b/.test(lower);

  const wantsDeps = /\b(dependenc(y|ies)|packages?|librar(y|ies)|third[- ]party|npm|requirements)\b/.test(lower);
  const wantsModules = /\b(relationships?|depends on|dependency graph|module graph|between modules|coupling|imports?)\b/.test(lower);
  const wantsBugs = /\b(bugs?|issues?|suspicious|smells?|vulnerab\w*|security|problems?|risky|code review)\b/.test(lower);
  const wantsOnboarding = /\b(onboard\w*|getting started|new (developer|joiner|hire)s?|guide)\b/.test(lower);

  let result = null;
  if (wantsOnboarding) result = answerOnboarding(index);
  else if (wantsBugs && !known.length) result = answerBugs(index);
  else if (wantsDeps && !known.length && !wantsModules) result = answerDependencies(index);
  else if (wantsModules && !known.length) result = answerModules(index);
  else if (route && route.routes.length && (wantsTrace || known.length === 0)) result = answerTraceRoute(index, route);
  else if (route && !route.routes.length && /\b(GET|POST|PUT|PATCH|DELETE)\s+\//i.test(q)) result = notFound(index, `${route.method || ''} ${route.path}`.trim(), q);
  else if (wantsTrace && known.length) {
    const s = known[0].symbols[0];
    result = traceToAnswer(index, buildTrace(index, [{ symbol: s, via: null }]), `Execution flow starting at \`${s.name}\`, in call order:`);
  } else if ((wantsTrace || wantsCallers) && !known.length && unknown.length) result = notFound(index, unknown[0], q);
  else if (wantsCallers && known.length) result = answerCallers(index, known[0]);
  else if (wantsEntry) result = answerEntryPoints(index);
  else if (wantsRoutes && !known.length) result = answerRoutes(index);
  else if (wantsArch && !known.length) result = answerArchitecture(index);
  else if (known.length) result = answerExplain(index, known);
  else if (unknown.length) result = notFound(index, unknown[0], q);

  if (!result) result = answerTopic(index, q);
  if (!result) result = notFound(index, null, q);

  const facts = result.claims.filter((c) => c.type === 'fact');
  const inferences = result.claims.filter((c) => c.type === 'inference');
  const cited = facts.filter((c) => c.citations.length > 0);
  let badge = 'grounded';
  if (result.intent === 'onboarding') badge = 'grounded';
  else if (result.intent === 'bugs' && facts.length === 0) badge = 'grounded';
  else if (result.intent === 'not-found' || (facts.length === 0 && inferences.length === 0)) badge = 'not-found';
  else if (inferences.length > 0 || cited.length < facts.length) badge = 'inferred';

  return {
    id: id(),
    repoId: index.repo.id,
    question: q,
    intent: result.intent,
    badge,
    summary: result.summary,
    claims: result.claims,
    suggestions: result.suggestions || [],
    trace: result.trace || null,
    markdown: result.markdown || null,
    indexedAt: index.repo.indexedAt,
    stats: { facts: facts.length, cited: cited.length, inferences: inferences.length, citations: result.claims.reduce((n, c) => n + c.citations.length, 0) },
    createdAt: new Date().toISOString(),
  };
}
