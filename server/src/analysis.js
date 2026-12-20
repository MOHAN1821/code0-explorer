// Static analysis: suspicious-code rules, module graphs, architecture diagrams, onboarding guide and reports.
// Everything here is computed from the index; nothing is invented.

const JS_LIKE = new Set(['JavaScript', 'TypeScript']);

const RULES = [
  { id: 'empty-catch', severity: 'medium', langs: null, re: /catch\s*(\([^)]*\))?\s*\{\s*\}/, message: 'Empty catch block silently swallows errors.' },
  { id: 'bare-except', severity: 'medium', langs: ['Python'], re: /^\s*except\s*:\s*(pass)?\s*$/, message: 'Bare `except:` catches everything, including KeyboardInterrupt.' },
  { id: 'except-pass', severity: 'medium', langs: ['Python'], re: /^\s*except\b[^:]*:\s*pass\s*$/, message: 'Exception is caught and ignored (`pass`).' },
  { id: 'eval', severity: 'high', langs: null, re: /\b(eval|new Function)\s*\(/, message: 'Dynamic code execution (`eval` / `new Function`) is a security risk.' },
  { id: 'hardcoded-secret', severity: 'high', langs: null, re: /\w*(secret|password|passwd|api[_-]?key|token|private[_-]?key)\w*['"]?\s*[:=]\s*(?:[^'"\n]*(?:\|\||\?\?|\bor\b)\s*)?['"][^'"\s]{6,}['"]/i, message: 'Possible hard-coded secret or credential.' },
  { id: 'loose-equality', severity: 'low', langs: [...JS_LIKE], re: /[^=!<>]==[^=]|!=[^=]/, message: 'Loose equality (`==` / `!=`) can coerce types unexpectedly.' },
  { id: 'console-log', severity: 'info', langs: [...JS_LIKE], re: /\bconsole\.(log|debug)\(/, message: 'Debug logging left in code.' },
  { id: 'todo', severity: 'info', langs: null, re: /(\/\/|#|\/\*|\*)\s*(TODO|FIXME|HACK|XXX)\b/, message: 'Unresolved TODO/FIXME marker.' },
  { id: 'sql-concat', severity: 'high', langs: null, re: /(SELECT|INSERT|UPDATE|DELETE)\s.+(\+\s*\w|\$\{)/i, message: 'SQL built by string concatenation/interpolation (possible injection).' },
  { id: 'disabled-tls', severity: 'high', langs: null, re: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False/, message: 'TLS certificate verification disabled.' },
];

const stripStrings = (l) => l.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');

export function scanIssues(file, lines, language) {
  const out = [];
  if (!language || language === 'Other' || ['JSON', 'YAML', 'Markdown', 'TOML', 'XML', 'HTML', 'CSS', 'SCSS'].includes(language)) return out;
  lines.forEach((line, i) => {
    if (line.length > 400) return;
    for (const r of RULES) {
      if (r.langs && !r.langs.includes(language)) continue;
      const target = r.id === 'hardcoded-secret' || r.id === 'todo' || r.id === 'sql-concat' ? line : stripStrings(line);
      if (r.id === 'loose-equality' && /^\s*(\/\/|\*)/.test(line)) continue;
      if (r.re.test(target)) out.push({ rule: r.id, severity: r.severity, message: r.message, file, line: i + 1, excerpt: line.trim().slice(0, 160) });
    }
  });
  return out;
}

export function symbolIssues(symbols) {
  const out = [];
  for (const s of symbols) {
    if (s.kind === 'class') continue;
    const len = s.endLine - s.startLine + 1;
    if ((s.complexity || 1) >= 15) out.push({ rule: 'high-complexity', severity: 'medium', message: `\`${s.name}\` has cyclomatic complexity ${s.complexity} (≥ 15). Consider splitting it.`, file: s.file, line: s.startLine, excerpt: `${s.name}(…)` });
    if (len >= 120) out.push({ rule: 'long-function', severity: 'low', message: `\`${s.name}\` is ${len} lines long.`, file: s.file, line: s.startLine, excerpt: `${s.name}(…)` });
  }
  return out;
}

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

// ---------- graphs ----------

export function folderOf(file, depth = 2) {
  const parts = file.split('/');
  if (parts.length === 1) return '(root)';
  return parts.slice(0, Math.min(depth, parts.length - 1)).join('/');
}

export function moduleGraph(index, { level = 'file', limit = 80 } = {}) {
  const code = index.files.filter((f) => f.isCode !== false && f.language !== 'Other');
  const edges = new Map();
  for (const f of code) {
    for (const target of new Set(Object.values(f.imports || {}))) {
      if (!index.fileByPath.has(target) || target === f.path) continue;
      const a = level === 'folder' ? folderOf(f.path) : f.path;
      const b = level === 'folder' ? folderOf(target) : target;
      if (a === b) continue;
      const k = `${a}→${b}`;
      edges.set(k, { source: a, target: b, count: (edges.get(k)?.count || 0) + 1 });
    }
  }
  // call-based edges between files (for languages without resolvable imports)
  for (const s of index.symbols) {
    s.calls.forEach((c, i) => {
      const t = index.resolved.get(`${s.id}:${i}`);
      if (!t || t.file === s.file) return;
      const a = level === 'folder' ? folderOf(s.file) : s.file;
      const b = level === 'folder' ? folderOf(t.file) : t.file;
      if (a === b) return;
      const k = `${a}→${b}`;
      if (!edges.has(k)) edges.set(k, { source: a, target: b, count: 0, viaCalls: true });
      edges.get(k).calls = (edges.get(k).calls || 0) + 1;
    });
  }
  const degree = new Map();
  for (const e of edges.values()) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }
  let nodeIds = level === 'folder' ? [...new Set(code.map((f) => folderOf(f.path)))] : code.map((f) => f.path);
  const truncated = nodeIds.length > limit;
  if (truncated) nodeIds = nodeIds.sort((a, b) => (degree.get(b) || 0) - (degree.get(a) || 0)).slice(0, limit);
  const keep = new Set(nodeIds);
  const nodes = nodeIds.map((id) => {
    const filesIn = level === 'folder' ? code.filter((f) => folderOf(f.path) === id) : [index.fileByPath.get(id)];
    return {
      id,
      label: level === 'folder' ? `${id}/` : id.split('/').pop(),
      group: level === 'folder' ? id.split('/')[0] : folderOf(id),
      files: filesIn.length,
      symbols: filesIn.reduce((n, f) => n + (f?.symbolCount || 0), 0),
      lines: filesIn.reduce((n, f) => n + (f?.lines || 0), 0),
      inDegree: [...edges.values()].filter((e) => e.target === id).length,
      outDegree: [...edges.values()].filter((e) => e.source === id).length,
    };
  });
  return { level, nodes, edges: [...edges.values()].filter((e) => keep.has(e.source) && keep.has(e.target)), truncated, totalNodes: level === 'folder' ? new Set(code.map((f) => folderOf(f.path))).size : code.length };
}

export function callGraph(index, symbolId, depth = 2) {
  const root = index.byId.get(symbolId);
  if (!root) return null;
  const nodes = new Map([[root.id, { ...brief(root), role: 'root' }]]);
  const edges = [];
  const walkOut = (s, d) => {
    if (d > depth) return;
    for (const { target } of index.calleesOf(s)) {
      if (!nodes.has(target.id)) nodes.set(target.id, { ...brief(target), role: 'callee', depth: d });
      if (!edges.find((e) => e.source === s.id && e.target === target.id)) edges.push({ source: s.id, target: target.id });
      walkOut(target, d + 1);
    }
  };
  const walkIn = (s, d) => {
    if (d > depth) return;
    for (const { caller } of index.callers.get(s.id) || []) {
      if (!nodes.has(caller.id)) nodes.set(caller.id, { ...brief(caller), role: 'caller', depth: d });
      if (!edges.find((e) => e.source === caller.id && e.target === s.id)) edges.push({ source: caller.id, target: s.id });
      walkIn(caller, d + 1);
    }
  };
  walkOut(root, 1);
  walkIn(root, 1);
  return { root: root.id, nodes: [...nodes.values()].slice(0, 120), edges };
}

export const brief = (s) => ({ id: s.id, name: s.name, kind: s.kind, file: s.file, startLine: s.startLine, endLine: s.endLine, complexity: s.complexity || 1, documented: !!s.doc });

export function architectureMermaid(index) {
  const g = moduleGraph(index, { level: 'folder', limit: 18 });
  const idOf = (n) => `n${g.nodes.findIndex((x) => x.id === n)}`;
  const lines = ['flowchart LR'];
  for (const n of g.nodes) lines.push(`  ${idOf(n.id)}["${n.label.replace(/"/g, "'")}<br/>${n.files} files · ${n.symbols} symbols"]`);
  const eps = (index.repo.entryPoints || []).filter((e) => e.kind === 'server' || e.kind === 'main');
  if (eps.length) {
    lines.push('  entry(("Entry"))');
    for (const e of eps.slice(0, 3)) {
      const f = folderOf(e.file);
      if (g.nodes.find((n) => n.id === f)) lines.push(`  entry --> ${idOf(f)}`);
    }
  }
  for (const e of g.edges.sort((a, b) => (b.count + (b.calls || 0)) - (a.count + (a.calls || 0))).slice(0, 40)) {
    const w = e.count + (e.calls || 0);
    lines.push(`  ${idOf(e.source)} -->|${w}| ${idOf(e.target)}`);
  }
  if (g.nodes.length === 0) lines.push('  empty["No source modules found"]');
  return { mermaid: lines.join('\n'), graph: g };
}

// ---------- complexity ----------

export function complexityReport(index) {
  const fns = index.symbols.filter((s) => s.kind !== 'class');
  const buckets = { 'Simple (1–5)': 0, 'Moderate (6–10)': 0, 'Complex (11–20)': 0, 'Very complex (21+)': 0 };
  for (const s of fns) {
    const c = s.complexity || 1;
    buckets[c <= 5 ? 'Simple (1–5)' : c <= 10 ? 'Moderate (6–10)' : c <= 20 ? 'Complex (11–20)' : 'Very complex (21+)']++;
  }
  const g = moduleGraph(index, { level: 'file', limit: 100000 });
  const hubs = [...g.nodes].sort((a, b) => b.inDegree - a.inDegree).slice(0, 8).filter((n) => n.inDegree > 0);
  return {
    buckets,
    topFunctions: [...fns].sort((a, b) => (b.complexity || 1) - (a.complexity || 1)).slice(0, 10).map(brief),
    largestFiles: [...index.files].filter((f) => f.isCode).sort((a, b) => b.lines - a.lines).slice(0, 8).map((f) => ({ path: f.path, lines: f.lines, symbols: f.symbolCount, complexityMax: f.complexityMax })),
    hubs: hubs.map((n) => ({ path: n.id, importedBy: n.inDegree, imports: n.outDegree })),
    documentedRatio: fns.length ? fns.filter((s) => s.doc).length / fns.length : 0,
  };
}

// ---------- documents ----------

const fmtList = (arr, f) => (arr.length ? arr.map(f).join('\n') : '_None found in the index._');

export function onboardingMarkdown(index, issues = []) {
  const r = index.repo;
  const s = r.stats;
  const langs = Object.entries(s.languages || {}).sort((a, b) => b[1] - a[1]);
  const cx = complexityReport(index);
  const arch = moduleGraph(index, { level: 'folder', limit: 30 });
  const scripts = (r.entryPoints || []).filter((e) => e.kind === 'script');
  const runtime = (r.entryPoints || []).filter((e) => e.kind !== 'script' && e.kind !== 'manifest');
  const deps = (r.dependencies || []).filter((d) => !d.dev);
  const docSyms = index.symbols.filter((x) => x.doc && x.kind !== 'class');
  const keySyms = [...docSyms].sort((a, b) => (index.callers.get(b.id)?.length || 0) - (index.callers.get(a.id)?.length || 0)).slice(0, 8);
  return `# Onboarding guide: ${r.name}

_Generated from the code index on ${new Date(r.indexedAt).toLocaleString()}${r.git?.branch ? ` (branch \`${r.git.branch}\`${r.git.commit ? ` @ \`${r.git.commit}\`` : ''})` : ''}. Every item links to a real file._

## 1. At a glance
- **${s.files} files** (${s.sourceFiles} source, ${s.testFiles || 0} tests), **${(s.codeLines || 0).toLocaleString()} lines of code**
- **${s.functions ?? s.symbols} functions/methods**, ${s.classes || 0} classes, ${s.routes} HTTP routes
- Languages: ${langs.map(([l, n]) => `${l} (${n})`).join(', ') || 'n/a'}
- Average function complexity: **${s.avgComplexity ?? '–'}** · documented functions: **${Math.round(cx.documentedRatio * 100)}%**

## 2. How to run it
${fmtList(scripts, (e) => `- \`${e.label.replace(/^npm run (\S+) → .*/, 'npm run $1')}\`: ${e.label.split('→')[1]?.trim() || e.label} _(${e.file}:${e.line})_`)}

## 3. Where execution starts
${fmtList(runtime, (e) => `- ${e.label}: \`${e.file}:${e.line}\``)}

## 4. Project structure
${fmtList(arch.nodes.sort((a, b) => b.files - a.files).slice(0, 12), (n) => `- \`${n.label}\`: ${n.files} files, ${n.symbols} symbols, imports ${n.outDegree} module(s), used by ${n.inDegree}`)}

## 5. API surface
${fmtList((r.routes || []).slice(0, 25), (rt) => `- \`${rt.method} ${rt.fullPath}\` → ${rt.handlers.map((h) => `\`${h}\``).join(' → ') || 'inline handler'} _(${rt.file}:${rt.line})_`)}

## 6. Key functions to read first
_Documented functions with the most callers._
${fmtList(keySyms, (x) => `- \`${x.name}\` (${x.file}:${x.startLine}): ${x.doc}`)}

## 7. Most-depended-on files
${fmtList(cx.hubs, (h) => `- \`${h.path}\`: imported by ${h.importedBy} file(s)`)}

## 8. External dependencies
${fmtList(deps.slice(0, 25), (d) => `- \`${d.name}\` ${d.version} (${d.ecosystem})`)}

## 9. Watch out for
${fmtList(issues.filter((i) => i.severity === 'high' || i.severity === 'medium').slice(0, 10), (i) => `- **${i.severity}**: ${i.message} _(${i.file}:${i.line})_`)}

## 10. Complexity hotspots
${fmtList(cx.topFunctions.filter((f) => f.complexity > 5).slice(0, 6), (f) => `- \`${f.name}\` complexity ${f.complexity} _(${f.file}:${f.startLine})_`)}
`;
}

export function architectureReport(index, issues = []) {
  const r = index.repo;
  const { mermaid, graph } = architectureMermaid(index);
  const cx = complexityReport(index);
  const sev = {};
  for (const i of issues) sev[i.severity] = (sev[i.severity] || 0) + 1;
  return `# Architecture report: ${r.name}

Generated by Code0 Explorer on ${new Date().toLocaleString()} from the index of ${new Date(r.indexedAt).toLocaleString()}.
Source: ${r.source === 'github' ? r.github?.url : r.rootPath}

## Summary
| Metric | Value |
|---|---|
| Files | ${r.stats.files} (${r.stats.sourceFiles} source, ${r.stats.testFiles || 0} tests) |
| Lines of code | ${(r.stats.codeLines || 0).toLocaleString()} |
| Functions / classes | ${r.stats.functions ?? r.stats.symbols} / ${r.stats.classes || 0} |
| Call sites | ${r.stats.calls} |
| HTTP routes | ${r.stats.routes} |
| Avg / max complexity | ${r.stats.avgComplexity} / ${r.stats.maxComplexity} |
| Documented functions | ${Math.round(cx.documentedRatio * 100)}% |
| Issues | ${Object.entries(sev).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'} |

## Module diagram
\`\`\`mermaid
${mermaid}
\`\`\`

## Modules
| Module | Files | Symbols | Imports | Imported by |
|---|---|---|---|---|
${graph.nodes.map((n) => `| \`${n.label}\` | ${n.files} | ${n.symbols} | ${n.outDegree} | ${n.inDegree} |`).join('\n')}

## Entry points
${fmtList(r.entryPoints || [], (e) => `- ${e.label}: \`${e.file}:${e.line}\``)}

## HTTP routes
${fmtList(r.routes || [], (rt) => `- \`${rt.method} ${rt.fullPath}\` → ${rt.handlers.join(' → ') || 'inline'} (\`${rt.file}:${rt.line}\`)`)}

## Complexity hotspots
| Function | File | Complexity |
|---|---|---|
${cx.topFunctions.map((f) => `| \`${f.name}\` | ${f.file}:${f.startLine} | ${f.complexity} |`).join('\n')}

## Most-depended-on files
${fmtList(cx.hubs, (h) => `- \`${h.path}\`: imported by ${h.importedBy}`)}

## Dependencies
${fmtList(r.dependencies || [], (d) => `- \`${d.name}\` ${d.version}${d.dev ? ' (dev)' : ''}`)}

## Issues
${fmtList([...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]).slice(0, 50), (i) => `- **${i.severity}** \`${i.rule}\`: ${i.message} (\`${i.file}:${i.line}\`)`)}
`;
}
