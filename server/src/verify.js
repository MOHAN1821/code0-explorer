// Trust verification: checks any explanation (AI-generated or pasted) against the code index.
// Results are deterministic: an identifier is "verified" only if it exists in the index, a relationship
// ("A calls B") only if the call graph contains it, and a citation only if the cited snippet mentions the claim's subject.
import { tokens } from './answerEngine.js';

const COMMON = new Set(('the a an and or but if then else for while with without this that these those it its is are was were be been being of in on at to from by as into over under ' +
  'function functions method methods class classes file files module modules code value values data object objects array string number boolean true false null undefined ' +
  'javascript typescript python java kotlin golang rust ruby php swift scala dart markdown json yaml html css sql nodejs github '
  + 'request response req res user users error errors api app server client database route routes token tokens json http https get post put patch delete id ids name names ' +
  'returns return calls called call uses use using used handles handle handled middleware handler handlers service services controller repository config')
  .split(' '));

const TECH = {
  PostgreSQL: { re: /\b(postgres(ql)?)\b/i, pkgs: ['pg', 'postgres', 'psycopg2', 'psycopg2-binary', 'asyncpg', 'pg-promise', 'org.postgresql:postgresql'] },
  MongoDB: { re: /\b(mongo(db)?|mongoose)\b/i, pkgs: ['mongodb', 'mongoose', 'pymongo', 'motor'] },
  MySQL: { re: /\bmysql\b/i, pkgs: ['mysql', 'mysql2', 'pymysql', 'mysqlclient', 'mysql:mysql-connector-java'] },
  Redis: { re: /\bredis\b/i, pkgs: ['redis', 'ioredis'] },
  SQLite: { re: /\bsqlite\b/i, pkgs: ['sqlite3', 'better-sqlite3', 'sqlite'] },
  GraphQL: { re: /\bgraphql\b/i, pkgs: ['graphql', '@apollo/server', 'apollo-server', 'graphene'] },
  React: { re: /\breact\b/i, pkgs: ['react'] },
  Express: { re: /\bexpress(\.js)?\b/i, pkgs: ['express'] },
  Django: { re: /\bdjango\b/i, pkgs: ['django', 'Django'] },
  Flask: { re: /\bflask\b/i, pkgs: ['flask', 'Flask'] },
  Kafka: { re: /\bkafka\b/i, pkgs: ['kafkajs', 'kafka-python', 'confluent-kafka'] },
  Stripe: { re: /\bstripe\b/i, pkgs: ['stripe'] },
  JWT: { re: /\b(jwt|json web token)s?\b/i, pkgs: ['jsonwebtoken', 'jose', 'pyjwt', 'PyJWT', 'jwt'] },
};

function techMentions(index, sentence) {
  const out = [];
  const known = new Set([...(index.repo.dependencies || []).map((d) => d.name.toLowerCase()), ...index.files.flatMap((f) => Object.values(f.imports || {}).map((v) => String(v).toLowerCase()))]);
  for (const [name, t] of Object.entries(TECH)) {
    if (!t.re.test(sentence)) continue;
    const found = t.pkgs.some((p) => known.has(p.toLowerCase()) || [...known].some((k) => k.startsWith(`${p.toLowerCase()}/`)));
    out.push({ ident: name, status: found ? 'verified' : 'unknown', type: 'technology' });
  }
  return out;
}

const RELATION_PATTERNS = [
  { re: /`?([A-Za-z_][\w$]*)`?\s*(?:\(\))?\s+(?:calls|invokes|delegates to|uses)\s+`?([A-Za-z_][\w$]*)`?/g, kind: 'calls' },
  { re: /`?([A-Za-z_][\w$]*)`?\s*(?:\(\))?\s+is\s+called\s+(?:by|from)\s+`?([A-Za-z_][\w$]*)`?/g, kind: 'calledBy' },
];

const BUILTINS = new Set(['__name__', '__main__', '__init__', 'self', 'cls', 'this', 'req', 'res', 'next', 'err', 'module.exports', 'exports', 'require', 'process.env', 'console.log', 'JSON.parse', 'JSON.stringify', 'Promise', 'async', 'await', 'null', 'undefined', 'None', 'True', 'False', 'main', 'node:test', 'node:assert']);

function splitSentences(text) {
  const withoutCode = text.replace(/```[\s\S]*?```/g, ' ').replace(/\be\.g\./gi, 'eg').replace(/\bi\.e\./gi, 'ie').replace(/\b(etc|vs)\./gi, '$1');
  const out = [];
  for (const raw of withoutCode.split(/\n+/)) {
    const line = raw.trim();
    if (!line || /^#{1,6}\s/.test(line) || line.startsWith('>') || /^[-*_]{3,}$/.test(line) || /^\|/.test(line)) continue;
    const isItem = /^(?:[-*+]|\d+\.)\s+/.test(line);
    const body = line.replace(/^(?:[-*+]|\d+\.)\s+/, '');
    const parts = isItem ? [body] : body.split(/(?<=[.!?])\s+(?=[A-Z`*_(])/);
    for (const p of parts) {
      const t = p.trim();
      if (t.length > 3 && !/:\s*$/.test(t) && !/^\*\*[^*]+\*\*:?$/.test(t)) out.push(t);
    }
  }
  return out;
}

function extractIdentifiers(sentence) {
  const ids = new Set();
  for (const m of sentence.matchAll(/`([^`]+)`/g)) {
    const t = m[1].trim();
    for (const part of t.split(/\s*(?:→|->|=>)\s*/)) if (/^[\w$./:-]+(\(\))?$/.test(part)) ids.add(part.replace(/\(\)$/, ''));
  }
  const plain = sentence.replace(/`[^`]+`/g, ' ').replace(/\[[0-9, ]+\]/g, ' ').replace(/(^|[\s(])[_*]+|[_*]+(?=[\s).,:;!?]|$)/g, '$1 ');
  for (const m of plain.matchAll(/\b([A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)*)(\(\))?/g)) {
    const t = m[1];
    const codey = /[a-z][A-Z]/.test(t) || /_/.test(t.replace(/^_+/, '')) || m[2] || (t.includes('.') && !/\.(js|ts|py)$/.test(t) && /[a-z]\.[a-z]/i.test(t));
    if (codey && !COMMON.has(t.toLowerCase())) ids.add(t);
  }
  for (const m of plain.matchAll(/\b([\w-]+\/[\w./-]+\.[a-z]{1,5})\b/g)) ids.add(m[1]);
  return [...ids].filter((x) => x.length > 2);
}

function lookup(index, rawIdent) {
  const ident = rawIdent.replace(/:\d+(-\d+)?$/, '');
  const name = ident.split('.').pop();
  if ((index.repo.entryPoints || []).some((e) => e.label.includes(ident))) return { status: 'verified', type: 'entry-point' };
  if (BUILTINS.has(ident)) return { status: 'verified', type: 'builtin' };
  if (ident.endsWith('/') || index.files.some((f) => f.path.startsWith(`${ident.replace(/\/$/, '')}/`))) {
    if (index.files.some((f) => f.path.startsWith(`${ident.replace(/\/$/, '')}/`))) return { status: 'verified', type: 'folder' };
  }
  if (index.symbols.some((x) => x.params?.includes(ident))) return { status: 'verified', type: 'parameter' };
  if (ident.includes('.') && !/\//.test(ident) && !/\.(js|jsx|ts|tsx|py|java|go|rb|php|cs|rs|kt|json|md|yml|yaml)$/.test(ident)) {
    const head = ident.split('.')[0];
    const headKnown = BUILTINS.has(head) || index.byName.has(head.toLowerCase()) || index.files.some((f) => Object.keys(f.imports || {}).includes(head) || f.path.split('/').pop().replace(/\.\w+$/, '') === head) || index.symbols.some((x) => x.calls.some((c) => c.object === head)) || index.symbols.some((x) => x.params?.includes(head));
    if (!headKnown) return { status: 'unknown', type: 'symbol' };
    if (index.files.some((f) => Object.keys(f.imports || {}).includes(head)) && index.symbols.some((x) => x.calls.some((c) => c.object === head && c.name === name))) return { status: 'verified', type: 'call' };
  }
  if (/\//.test(ident) || /\.(js|jsx|ts|tsx|py|java|go|rb|php|cs|rs|kt|json|md|yml|yaml)$/.test(ident)) {
    const file = index.files.find((f) => f.path === ident || f.path.endsWith(`/${ident}`) || f.path.split('/').pop() === ident);
    if (file) return { status: 'verified', type: 'file', ref: { file: file.path, startLine: 1, endLine: file.lines, rangeHash: file.hash, fileHash: file.hash } };
    return { status: 'unknown', type: 'file' };
  }
  const syms = index.byName.get(name.toLowerCase())?.filter((s) => s.name === name) || index.byName.get(name.toLowerCase());
  if (syms?.length) {
    const s = syms[0];
    return { status: 'verified', type: s.kind, symbols: syms.length, ref: index.symCite(s) };
  }
  const route = (index.repo.routes || []).find((r) => r.fullPath === ident || r.path === ident);
  if (route) return { status: 'verified', type: 'route', ref: index.cite(route.file, route.line, route.endLine, route.rangeHash) };
  const dep = (index.repo.dependencies || []).find((d) => d.name === ident || d.name === name);
  if (dep) return { status: 'verified', type: 'dependency', ref: index.cite(dep.source, dep.line, dep.line, dep.rangeHash) };
  const imported = index.files.some((f) => Object.keys(f.imports || {}).includes(name) || Object.values(f.imports || {}).some((v) => String(v) === ident));
  if (imported) return { status: 'verified', type: 'import' };
  return { status: 'unknown', type: 'symbol' };
}

function checkRelation(index, kind, a, b) {
  const caller = kind === 'calls' ? a : b;
  const callee = kind === 'calls' ? b : a;
  const callers = index.byName.get(caller.toLowerCase()) || [];
  const callees = index.byName.get(callee.toLowerCase()) || [];
  if (!callers.length) return null;
  if (!callees.length) return /[a-z][A-Z]|_/.test(callee) ? { ok: false } : null;
  for (const c of callers) {
    for (const { target, call } of index.calleesOf(c)) {
      if (target.name === callee) return { ok: true, ref: index.callCite(c, call) };
    }
    const raw = c.calls.find((x) => x.name === callee);
    if (raw) return { ok: true, ref: index.callCite(c, raw) };
  }
  return { ok: false };
}

export function verifyText(index, text, { sources = [], snippets = {} } = {}) {
  const sentences = splitSentences(text || '');
  const results = [];
  const unknownIds = new Set();
  const invalidCitations = new Set();
  const relationFailures = [];
  const notFoundSignals = /\b(not found|couldn'?t find|could not find|no (evidence|mention)|isn'?t in the (indexed|provided)|not (present|included) in the (context|index)|won'?t guess)\b/i;

  for (const sentence of sentences) {
    const cites = [...sentence.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    const validCites = [];
    for (const n of cites) {
      const src = sources.find((s) => s.n === n);
      if (!src) invalidCitations.add(n);
      else validCites.push(src);
    }
    const idents = extractIdentifiers(sentence);
    const citedText = validCites.map((src) => snippets[src.n] || '').join('\n');
    const checks = idents.map((ident) => {
      const l = lookup(index, ident);
      if (l.status === 'unknown' && citedText && citedText.includes(ident.split('.').pop())) return { ident, status: 'verified', type: 'in-cited-code' };
      return { ident, ...l };
    });
    for (const t of techMentions(index, sentence)) {
      for (let k = checks.length - 1; k >= 0; k--) if (TECH[t.ident].re.test(checks[k].ident) && checks[k].type !== 'dependency') checks.splice(k, 1);
      checks.push(t);
    }
    const abstaining = notFoundSignals.test(sentence);
    for (let k = checks.length - 1; k >= 0; k--) if (checks.findIndex((c) => c.ident.toLowerCase() === checks[k].ident.toLowerCase()) !== k) checks.splice(k, 1);
    if (!abstaining) for (const c of checks) if (c.status === 'unknown') unknownIds.add(c.type === 'technology' ? `${c.ident} (no matching dependency)` : c.ident);

    const relations = [];
    for (const { re, kind } of RELATION_PATTERNS) {
      for (const m of sentence.matchAll(re)) {
        const r = checkRelation(index, kind, m[1], m[2]);
        if (r) {
          relations.push({ kind, a: m[1], b: m[2], ...r });
          if (!r.ok) relationFailures.push(`${m[1]} ${kind === 'calls' ? 'calls' : 'is called by'} ${m[2]}`);
        }
      }
    }

    // a citation "supports" a sentence when the cited snippet mentions one of its identifiers (or it has none)
    const citeSupport = validCites.map((src) => {
      const snip = snippets[src.n] || '';
      const mentions = !idents.length || !snip || idents.some((i) => snip.includes(i.split('.').pop()));
      return { n: src.n, mentions };
    });

    const verifiedChecks = checks.filter((c) => c.status === 'verified');
    const unknownChecks = checks.filter((c) => c.status === 'unknown');
    let status;
    if (abstaining) status = 'abstained';
    else if (relations.some((r) => !r.ok) || (unknownChecks.length && !verifiedChecks.length && !validCites.length)) status = 'unsupported';
    else if (unknownChecks.length) status = 'partial';
    else if (validCites.length && citeSupport.some((c) => c.mentions)) status = 'supported';
    else if (verifiedChecks.length) status = 'supported';
    else if (validCites.length) status = 'partial';
    else status = 'no-evidence';

    results.push({
      text: sentence,
      status,
      citations: validCites.map((s) => s.n),
      identifiers: checks.map((c) => ({ ident: c.ident, status: c.status, type: c.type, ref: c.ref || null })),
      relations,
    });
  }

  const factual = results.filter((r) => r.status !== 'no-evidence' && r.status !== 'abstained');
  const supported = results.filter((r) => r.status === 'supported').length;
  const partial = results.filter((r) => r.status === 'partial').length;
  const unsupported = results.filter((r) => r.status === 'unsupported').length;
  const noEvidence = results.filter((r) => r.status === 'no-evidence').length;
  const coverage = factual.length ? (supported + 0.5 * partial) / factual.length : 0;
  const warnings = [];
  if (unknownIds.size) warnings.push({ type: 'unsupported', message: `Mentions ${unknownIds.size} identifier(s) that do not exist in the index: ${[...unknownIds].slice(0, 8).map((x) => `\`${x}\``).join(', ')}.` });
  if (relationFailures.length) warnings.push({ type: 'unsupported', message: `Relationships not found in the call graph: ${relationFailures.slice(0, 5).join('; ')}.` });
  if (invalidCitations.size) warnings.push({ type: 'unsupported', message: `Cites source(s) that were never provided: ${[...invalidCitations].map((n) => `[${n}]`).join(', ')}.` });
  if (!factual.length && results.length) warnings.push({ type: 'missing-context', message: 'No statement in this text can be checked against code: it names no files, symbols or citations.' });
  if (noEvidence > factual.length && factual.length) warnings.push({ type: 'missing-context', message: `${noEvidence} of ${results.length} statements are general prose with no code evidence.` });
  if (sources.length === 0 && factual.length) warnings.push({ type: 'missing-context', message: 'No source citations were attached, so only identifier and relationship checks were possible.' });

  let level = 'low';
  if (results[0]?.status === 'abstained' || (results.some((r) => r.status === 'abstained') && !factual.length)) level = 'abstained';
  else if (coverage >= 0.8 && !unknownIds.size && !relationFailures.length && !invalidCitations.size) level = 'high';
  else if (coverage >= 0.5 && unsupported <= 1) level = 'medium';

  return {
    level,
    coverage,
    counts: { sentences: results.length, supported, partial, unsupported, noEvidence, abstained: results.filter((r) => r.status === 'abstained').length },
    unknownIdentifiers: [...unknownIds],
    warnings,
    sentences: results,
  };
}

export { tokens };
