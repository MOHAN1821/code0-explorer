// Repository indexer: walks a folder, parses JS/TS (Babel AST) and Python (structural parser),
// and produces files, symbols, call edges, routes and entry points with exact line ranges + hashes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { scanIssues, symbolIssues } from './analysis.js';

const traverse = traverseModule.default || traverseModule;

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', 'vendor', '__pycache__',
  '.venv', 'venv', 'env', '.idea', '.vscode', 'target', '.cache', 'data',
]);
const JS_EXT = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx']);
const PY_EXT = new Set(['.py']);
export const LANG_BY_EXT = {
  '.js': 'JavaScript', '.jsx': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.ts': 'TypeScript', '.tsx': 'TypeScript',
  '.py': 'Python', '.java': 'Java', '.kt': 'Kotlin', '.go': 'Go', '.rs': 'Rust', '.cs': 'C#', '.php': 'PHP', '.rb': 'Ruby',
  '.c': 'C', '.h': 'C', '.cpp': 'C++', '.cc': 'C++', '.hpp': 'C++', '.swift': 'Swift', '.scala': 'Scala', '.dart': 'Dart',
  '.vue': 'Vue', '.svelte': 'Svelte', '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.sql': 'SQL', '.sh': 'Shell',
  '.json': 'JSON', '.yml': 'YAML', '.yaml': 'YAML', '.toml': 'TOML', '.md': 'Markdown', '.xml': 'XML', '.gradle': 'Gradle',
};
const DATA_LANGS = new Set(['JSON', 'YAML', 'TOML', 'Markdown', 'XML', 'HTML', 'CSS', 'SCSS']);
const HEURISTIC_LANGS = new Set(['Java', 'Kotlin', 'Go', 'Rust', 'C#', 'PHP', 'Ruby', 'C', 'C++', 'Swift', 'Scala', 'Dart']);
const DOC_FILES = new Set(['package.json', 'readme.md', 'requirements.txt', 'pyproject.toml', 'dockerfile', 'pom.xml', 'go.mod', 'cargo.toml', 'build.gradle', 'gemfile', 'composer.json', 'makefile']);
const MAX_FILES = 5000;
const MAX_BYTES = 512 * 1024;
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all', 'use']);

export const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

export function rangeHash(lines, start, end) {
  return hash(lines.slice(start - 1, end).join('\n'));
}

export function splitLines(text) {
  return text.replace(/\r\n/g, '\n').split('\n');
}

function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length && out.length < MAX_FILES) {
    const rel = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push(r);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        const isDoc = DOC_FILES.has(e.name.toLowerCase());
        const lockfile = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(e.name);
        if ((LANG_BY_EXT[ext] || isDoc) && !lockfile && !e.name.endsWith('.min.js') && !e.name.endsWith('.d.ts') && !e.name.endsWith('.map')) {
          out.push(r);
        }
      }
    }
  }
  return out.sort();
}

function readGitInfo(root) {
  try {
    const head = fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref:')) return { branch: 'detached', commit: head.slice(0, 7) };
    const ref = head.slice(5).trim();
    const branch = ref.replace('refs/heads/', '');
    let sha = '';
    const refFile = path.join(root, '.git', ref);
    if (fs.existsSync(refFile)) sha = fs.readFileSync(refFile, 'utf8').trim();
    else {
      const packed = path.join(root, '.git', 'packed-refs');
      if (fs.existsSync(packed)) {
        const line = fs.readFileSync(packed, 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
        if (line) sha = line.split(' ')[0];
      }
    }
    return { branch, commit: sha.slice(0, 7) || null };
  } catch {
    return { branch: null, commit: null };
  }
}

function cleanComment(text) {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*\/?\*+\/?\s?/, '').replace(/\*\/\s*$/, '').trim())
    .filter((l) => l && !l.startsWith('@'))
    .join(' ')
    .trim();
}

function resolveImport(fromFile, source, fileSet) {
  if (!source.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), source));
  const candidates = [base, ...[...JS_EXT].map((e) => base + e), ...[...JS_EXT].map((e) => `${base}/index${e}`)];
  return candidates.find((c) => fileSet.has(c)) || null;
}

function calleeInfo(callee) {
  if (!callee) return null;
  if (callee.type === 'Identifier') return { name: callee.name, object: null };
  if (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') {
    const prop = callee.property;
    const name = prop.type === 'Identifier' ? prop.name : prop.type === 'StringLiteral' ? prop.value : null;
    if (!name) return null;
    let object = null;
    if (callee.object.type === 'Identifier') object = callee.object.name;
    else if (callee.object.type === 'ThisExpression') object = 'this';
    else if (callee.object.type === 'MemberExpression' && callee.object.property.type === 'Identifier') object = callee.object.property.name;
    return { name, object };
  }
  return null;
}

function routeCallInfo(node) {
  if (!node || node.type !== 'CallExpression') return null;
  const info = calleeInfo(node.callee);
  const first = node.arguments[0];
  if (info?.object && HTTP_METHODS.has(info.name) && info.name !== 'use' && first?.type === 'StringLiteral' && first.value.startsWith('/')) {
    return { method: info.name.toUpperCase(), path: first.value };
  }
  return null;
}

const isFn = (n) => n && ['ArrowFunctionExpression', 'FunctionExpression'].includes(n.type);
const inlineHandlerName = (r) => `${r.method} ${r.path} handler`;

function parseJs(file, text, fileSet) {
  const symbols = [];
  const routes = [];
  const entryPoints = [];
  const imports = {}; // localName -> resolved file
  const mounts = []; // { prefix, localName, line }
  let ast;
  try {
    ast = parse(text, {
      sourceType: 'unambiguous',
      allowReturnOutsideFunction: true,
      errorRecovery: true,
      plugins: ['jsx', 'typescript', 'classProperties', 'decorators-legacy', 'dynamicImport', 'topLevelAwait'],
    });
  } catch (err) {
    return { symbols, routes, entryPoints, imports, mounts, error: err.message };
  }

  const stack = [];
  const docFor = (nodes) => {
    for (const n of nodes) {
      const c = n && n.leadingComments;
      if (c && c.length) {
        const last = c[c.length - 1];
        return { doc: cleanComment(last.value), docStart: last.loc.start.line, docEnd: last.loc.end.line };
      }
    }
    return {};
  };

  const pushSymbol = (p, name, kind, extra = {}) => {
    const node = p.node;
    const parents = [p.parentPath?.node, p.parentPath?.parentPath?.node, p.parentPath?.parentPath?.parentPath?.node];
    const sym = {
      name,
      kind,
      file,
      startLine: node.loc.start.line,
      endLine: node.loc.end.line,
      params: (node.params || []).map((x) => (x.type === 'Identifier' ? x.name : x.left?.name || x.argument?.name || '…')),
      calls: [],
      complexity: 1,
      className: extra.className || null,
      ...docFor([node, ...parents]),
    };
    symbols.push(sym);
    return sym;
  };

  const fnEnter = (p) => {
    const n = p.node;
    let name = null;
    let kind = 'function';
    let className = null;
    if ((n.type === 'FunctionDeclaration' || (n.type === 'FunctionExpression' && p.parent.type !== 'VariableDeclarator' && p.parent.type !== 'ObjectProperty')) && n.id) name = n.id.name;
    else if (n.type === 'ClassMethod' || n.type === 'ObjectMethod') {
      name = n.key.name || n.key.value;
      kind = n.type === 'ClassMethod' ? 'method' : 'function';
      if (n.type === 'ClassMethod') className = p.parentPath.parentPath.node.id?.name || null;
    } else if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression') {
      const par = p.parent;
      if (par.type === 'VariableDeclarator' && par.id.type === 'Identifier') name = par.id.name;
      else if (par.type === 'ObjectProperty' && (par.key.name || par.key.value)) name = par.key.name || par.key.value;
      else if (par.type === 'ClassProperty' && par.key.name) {
        name = par.key.name;
        kind = 'method';
        className = p.parentPath.parentPath.parentPath.node.id?.name || null;
      } else if (par.type === 'AssignmentExpression' && par.left.type === 'MemberExpression' && par.left.property.type === 'Identifier') {
        name = par.left.property.name;
        if (name === 'exports' && par.left.object.name === 'module') name = null;
      }
      // anonymous route handlers: router.get('/x', (req, res) => …) or router.get('/x', wrap(async (req, res) => …))
      if (!name) {
        const direct = routeCallInfo(par);
        const wrapped = par.type === 'CallExpression' ? routeCallInfo(p.parentPath.parent) : null;
        const r = direct || wrapped;
        if (r) {
          name = inlineHandlerName(r);
          kind = 'route handler';
        }
      }
    }
    if (name) {
      // use outer declarator node for range when it's a variable arrow function
      const sym = pushSymbol(p, name, kind, { className });
      stack.push(sym);
      p.setData('sym', sym);
    }
  };
  const fnExit = (p) => {
    if (p.getData('sym')) stack.pop();
  };

  traverse(ast, {
    ImportDeclaration(p) {
      const resolved = resolveImport(file, p.node.source.value, fileSet);
      for (const s of p.node.specifiers) imports[s.local.name] = resolved || p.node.source.value;
    },
    VariableDeclarator(p) {
      const init = p.node.init;
      if (init && init.type === 'CallExpression' && init.callee.name === 'require' && init.arguments[0]?.type === 'StringLiteral') {
        const src = init.arguments[0].value;
        const resolved = resolveImport(file, src, fileSet) || src;
        if (p.node.id.type === 'Identifier') imports[p.node.id.name] = resolved;
        if (p.node.id.type === 'ObjectPattern') for (const prop of p.node.id.properties) if (prop.value?.name) imports[prop.value.name] = resolved;
      }
    },
    ClassDeclaration: {
      enter(p) {
        if (p.node.id) pushSymbol(p, p.node.id.name, 'class');
      },
    },
    FunctionDeclaration: { enter: fnEnter, exit: fnExit },
    FunctionExpression: { enter: fnEnter, exit: fnExit },
    ArrowFunctionExpression: { enter: fnEnter, exit: fnExit },
    ClassMethod: { enter: fnEnter, exit: fnExit },
    ObjectMethod: { enter: fnEnter, exit: fnExit },
    'ConditionalExpression|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|CatchClause'(p) {
      if (stack.length) stack[stack.length - 1].complexity++;
    },
    SwitchCase(p) {
      if (p.node.test && stack.length) stack[stack.length - 1].complexity++;
    },
    LogicalExpression(p) {
      if (stack.length) stack[stack.length - 1].complexity++;
    },
    NewExpression(p) {
      const info = calleeInfo(p.node.callee);
      if (info && stack.length) stack[stack.length - 1].calls.push({ ...info, line: p.node.loc.start.line });
    },
    CallExpression(p) {
      const n = p.node;
      const info = calleeInfo(n.callee);
      if (!info) return;
      const line = n.loc.start.line;
      if (stack.length) stack[stack.length - 1].calls.push({ ...info, line });

      // Routes: app.get('/x', handler) / router.post(...)
      if (info.object && HTTP_METHODS.has(info.name) && n.arguments[0]?.type === 'StringLiteral' && n.arguments[0].value.startsWith('/')) {
        const rc = routeCallInfo(n);
        const handlers = n.arguments
          .slice(1)
          .map((a) => {
            if (a.type === 'Identifier') return a.name;
            if (a.type === 'MemberExpression') return a.property.name;
            if (rc && (isFn(a) || (a.type === 'CallExpression' && a.arguments.some(isFn)))) return inlineHandlerName(rc);
            return calleeInfo(a)?.name || null;
          })
          .filter(Boolean);
        if (info.name === 'use') {
          for (const h of handlers) mounts.push({ prefix: n.arguments[0].value, localName: h, line });
        } else {
          routes.push({ method: info.name.toUpperCase(), path: n.arguments[0].value, file, line, endLine: n.loc.end.line, handlers });
        }
      }
      // Entry points: app.listen(...)
      if (info.name === 'listen' && info.object) {
        entryPoints.push({ kind: 'server', label: `${info.object}.listen() starts the HTTP server`, file, line, endLine: n.loc.end.line });
      }
    },
    IfStatement: function ifMain(p) {
      if (stack.length) stack[stack.length - 1].complexity++;
      const src = text.slice(p.node.test.start, p.node.test.end).replace(/\s+/g, ' ');
      if (/require\.main\s*===?\s*module/.test(src)) {
        entryPoints.push({ kind: 'main', label: 'Runs when executed directly (require.main === module)', file, line: p.node.loc.start.line, endLine: p.node.loc.end.line });
      }
    },
  });
  return { symbols, routes, entryPoints, imports, mounts };
}

const PY_KEYWORDS = new Set(['if', 'for', 'while', 'return', 'print', 'with', 'elif', 'and', 'or', 'not', 'in', 'def', 'class', 'lambda', 'except', 'assert', 'yield', 'super', 'len', 'str', 'int', 'dict', 'list', 'set', 'tuple', 'range', 'isinstance', 'float', 'bool', 'open', 'sorted', 'enumerate', 'zip', 'type']);

function parsePy(file, lines) {
  const symbols = [];
  const routes = [];
  const entryPoints = [];
  const imports = {};
  const indentOf = (l) => l.match(/^\s*/)[0].length;
  const blockEnd = (i, indent) => {
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim() || l.trim().startsWith('#')) continue;
      if (indentOf(l) <= indent) break;
      end = j;
    }
    return end + 1;
  };
  const classStack = [];
  lines.forEach((line, i) => {
    const imp = line.match(/^\s*from\s+([\w.]+)\s+import\s+(.+)/) || line.match(/^\s*import\s+([\w.]+)(?:\s+as\s+(\w+))?/);
    if (imp) {
      if (line.trim().startsWith('from')) imp[2].split(',').forEach((n) => (imports[n.trim().split(' as ').pop()] = imp[1]));
      else imports[imp[2] || imp[1]] = imp[1];
    }
    if (/^if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(line)) {
      entryPoints.push({ kind: 'main', label: "Runs when executed directly (if __name__ == '__main__')", file, line: i + 1, endLine: blockEnd(i, 0) });
    }
    const m = line.match(/^(\s*)(?:async\s+)?(def|class)\s+(\w+)\s*(?:\(([^)]*)\)?)?\s*:?/);
    if (!m) return;
    const indent = m[1].length;
    while (classStack.length && classStack[classStack.length - 1].indent >= indent) classStack.pop();
    const start = i + 1;
    const end = blockEnd(i, indent);
    let doc;
    let docStart;
    let docEnd;
    const next = lines.slice(i + 1).findIndex((l) => l.trim());
    if (next >= 0) {
      const di = i + 1 + next;
      const t = lines[di].trim();
      if (t.startsWith('"""') || t.startsWith("'''")) {
        const q = t.slice(0, 3);
        let k = di;
        const parts = [t.slice(3)];
        if (!(t.length > 3 && t.endsWith(q))) {
          while (++k < lines.length && !lines[k].includes(q)) parts.push(lines[k].trim());
          if (k < lines.length) parts.push(lines[k].split(q)[0].trim());
        }
        doc = parts.join(' ').replace(q, '').trim();
        docStart = di + 1;
        docEnd = k + 1;
      }
    }
    const isClass = m[2] === 'class';
    const sym = {
      name: m[3],
      kind: isClass ? 'class' : classStack.length ? 'method' : 'function',
      file,
      startLine: start,
      endLine: end,
      params: isClass ? [] : (m[4] || '').split(',').map((s) => s.trim().split(/[:=]/)[0].trim()).filter((s) => s && s !== 'self' && s !== 'cls'),
      calls: [],
      className: !isClass && classStack.length ? classStack[classStack.length - 1].name : null,
      doc,
      docStart,
      docEnd,
    };
    // decorators: Flask/FastAPI routes
    for (let d = i - 1; d >= 0 && lines[d].trim().startsWith('@'); d--) {
      const r = lines[d].match(/@\w+\.(route|get|post|put|patch|delete)\(\s*['"]([^'"]+)['"](?:.*methods\s*=\s*\[([^\]]*)\])?/);
      if (r) {
        const method = r[1] === 'route' ? (r[3] ? r[3].replace(/['"\s]/g, '').split(',')[0] : 'GET') : r[1].toUpperCase();
        routes.push({ method: method.toUpperCase(), path: r[2], file, line: d + 1, endLine: d + 1, handlers: [m[3]] });
      }
    }
    if (!isClass) {
      sym.complexity = 1;
      for (let j = i + 1; j < end; j++) {
        const body = lines[j].replace(/#.*$/, '').replace(/(['"]).*?\1/g, '""');
        sym.complexity += (body.match(/\b(if|elif|for|while|except|and|or)\b/g) || []).length;
        for (const c of body.matchAll(/(?:(\w+)\.)?([A-Za-z_]\w*)\s*\(/g)) {
          if (PY_KEYWORDS.has(c[2]) || /^\s*(def|class)\s/.test(lines[j])) continue;
          sym.calls.push({ name: c[2], object: c[1] || null, line: j + 1 });
        }
      }
    } else {
      classStack.push({ name: m[3], indent });
    }
    symbols.push(sym);
  });
  return { symbols, routes, entryPoints, imports, mounts: [] };
}

function langOf(file) {
  const base = path.basename(file).toLowerCase();
  if (DOC_FILES.has(base) && !LANG_BY_EXT[path.extname(base)]) return 'Other';
  return LANG_BY_EXT[path.extname(file).toLowerCase()] || 'Other';
}

const GENERIC_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'sizeof', 'function', 'func', 'fn', 'def', 'class', 'super', 'this', 'throw', 'elif', 'else', 'match', 'when', 'try', 'typeof', 'print', 'println', 'printf']);

// Heuristic parser for brace/keyword languages (Java, Go, C#, PHP, Rust, Kotlin, Ruby, C/C++, Swift, Scala, Dart)
function parseGeneric(file, lines, language) {
  const symbols = [];
  const imports = {};
  const patterns = [
    { kind: 'class', re: /^\s*(?:export\s+|public\s+|private\s+|protected\s+|internal\s+|abstract\s+|final\s+|sealed\s+|open\s+|data\s+|static\s+|pub\s+)*(?:class|interface|struct|enum|trait|object|record)\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/ },
    { kind: 'function', re: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^\s*(?:public\s+|private\s+|protected\s+|static\s+|final\s+)*function\s+&?([A-Za-z_]\w*)\s*\(/ },
    { kind: 'function', re: /^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!]?)/ },
    { kind: 'function', re: /^\s*(?:override\s+|private\s+|public\s+|internal\s+|suspend\s+|inline\s+)*fun\s+(?:<[^>]+>\s*)?(?:[\w.]+\.)?([A-Za-z_]\w*)\s*\(/ },
    { kind: 'method', re: /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|protected|internal|static|final|virtual|override|async|synchronized|abstract)\s+)+[\w<>\[\],.?]+(?:<[^>]*>)?\s+([A-Za-z_]\w*)\s*\([^;]*$/ },
    { kind: 'function', re: /^(?!\s*(?:return|else|new|throw|await|yield|case|goto|delete|if|while|for|switch)\b)\s*[A-Za-z_][\w:<>*&,\s]*?[\s*&]+([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:const\s*)?(?:throws\s+[\w.,\s]+)?\{\s*$/ },
  ];
  const importRes = [/^\s*import\s+(?:static\s+)?([\w.]+)/, /^\s*using\s+([\w.]+)\s*;/, /^\s*use\s+([\w:]+)/, /^\s*require(?:_relative)?\s+['"]([^'"]+)/, /^\s*#include\s+[<"]([^>"]+)/];
  const braceLang = language !== 'Ruby';
  const starts = [];
  lines.forEach((line, i) => {
    for (const r of importRes) {
      const m = line.match(r);
      if (m) imports[m[1].split(/[.:/]/).pop().replace(/\W/g, '') || `i${i}`] = m[1];
    }
    if (/^\s*(\/\/|\*|#(?!include))/.test(line)) return;
    for (const p of patterns) {
      const m = line.match(p.re);
      if (m && !GENERIC_KEYWORDS.has(m[1])) {
        starts.push({ i, name: m[1], kind: p.kind });
        break;
      }
    }
  });
  starts.forEach((st, k) => {
    let end = st.i;
    if (braceLang) {
      let depth = 0;
      let opened = false;
      for (let j = st.i; j < lines.length && j < st.i + 2000; j++) {
        const l = lines[j].replace(/(["'])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
        for (const ch of l) {
          if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--;
        }
        end = j;
        if (opened && depth <= 0) break;
        if (!opened && j > st.i + 3) { end = st.i; break; }
      }
    } else {
      end = (starts[k + 1]?.i ?? lines.length) - 1;
    }
    const sym = { name: st.name, kind: st.kind === 'method' && starts.some((o) => o.kind === 'class' && o.i < st.i) ? 'method' : st.kind, file, startLine: st.i + 1, endLine: end + 1, params: [], calls: [], complexity: 1, className: null, heuristic: true };
    const doc = [];
    for (let d = st.i - 1; d >= 0 && /^\s*(\/\/\/?|\*|\/\*\*|#(?!include)|--)/.test(lines[d]); d--) doc.unshift(lines[d].replace(/^\s*(\/\/\/?|\/\*\*|\*\/?|#|--)\s?/, '').trim());
    const docText = doc.filter((x) => x && !x.startsWith('@')).join(' ').trim();
    if (docText) Object.assign(sym, { doc: docText, docStart: st.i + 1 - doc.length, docEnd: st.i });
    if (st.kind !== 'class') {
      for (let j = st.i + 1; j <= end; j++) {
        const body = lines[j].replace(/(["'])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '');
        sym.complexity += (body.match(/\b(if|for|while|case|catch|elif|elsif|when|rescue|except)\b|&&|\|\|/g) || []).length;
        for (const c of body.matchAll(/(?:([A-Za-z_]\w*)\s*(?:\.|->|::))?([A-Za-z_]\w*)\s*\(/g)) {
          if (!GENERIC_KEYWORDS.has(c[2])) sym.calls.push({ name: c[2], object: c[1] || null, line: j + 1 });
        }
      }
    }
    symbols.push(sym);
  });
  const entryPoints = [];
  lines.forEach((l, i) => {
    if (/\bpublic\s+static\s+void\s+main\s*\(|^\s*func\s+main\s*\(\s*\)|^\s*fn\s+main\s*\(|\bint\s+main\s*\(|static\s+(async\s+)?\w*\s*Main\s*\(/.test(l)) {
      entryPoints.push({ kind: 'main', label: 'Program entry point (main function)', file, line: i + 1, endLine: i + 1 });
    }
    if (/@SpringBootApplication/.test(l)) entryPoints.push({ kind: 'main', label: 'Spring Boot application class', file, line: i + 1, endLine: i + 1 });
  });
  const routes = [];
  lines.forEach((l, i) => {
    const m = l.match(/@(Get|Post|Put|Delete|Patch|Request)Mapping\s*\(\s*(?:value\s*=\s*|path\s*=\s*)?"([^"]*)"/);
    if (m) {
      const next = symbols.find((s) => s.startLine > i + 1 && s.kind !== 'class');
      routes.push({ method: m[1] === 'Request' ? 'ANY' : m[1].toUpperCase(), path: m[2] || '/', file, line: i + 1, endLine: i + 1, handlers: next ? [next.name] : [] });
    }
  });
  return { symbols, routes, entryPoints, imports, mounts: [] };
}

function resolvePyImport(fromFile, mod, fileSet) {
  const rel = mod.startsWith('.');
  const clean = mod.replace(/^\.+/, '').replace(/\./g, '/');
  const baseDirs = rel ? [path.posix.dirname(fromFile)] : ['', path.posix.dirname(fromFile), 'src'];
  for (const b of baseDirs) {
    const base = b ? `${b}/${clean}` : clean;
    for (const c of [`${base}.py`, `${base}/__init__.py`]) if (fileSet.has(c)) return c;
  }
  return null;
}

function readDependencies(root, fileSet) {
  const deps = [];
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  if (fileSet.has('package.json')) {
    try {
      const pkg = JSON.parse(read('package.json'));
      for (const [n, v] of Object.entries(pkg.dependencies || {})) deps.push({ name: n, version: v, ecosystem: 'npm', dev: false, source: 'package.json' });
      for (const [n, v] of Object.entries(pkg.devDependencies || {})) deps.push({ name: n, version: v, ecosystem: 'npm', dev: true, source: 'package.json' });
    } catch { /* invalid */ }
  }
  if (fileSet.has('requirements.txt')) {
    for (const l of read('requirements.txt').split(/\r?\n/)) {
      const m = l.trim().match(/^([A-Za-z0-9_.\-\[\]]+)\s*([=<>!~].*)?$/);
      if (m && !l.trim().startsWith('#')) deps.push({ name: m[1], version: (m[2] || '').trim() || '*', ecosystem: 'pip', dev: false, source: 'requirements.txt' });
    }
  }
  if (fileSet.has('go.mod')) {
    for (const m of read('go.mod').matchAll(/^\s*([\w./\-]+\.[\w./\-]+)\s+(v[\w.\-+]+)/gm)) deps.push({ name: m[1], version: m[2], ecosystem: 'go', dev: false, source: 'go.mod' });
  }
  if (fileSet.has('pom.xml')) {
    for (const m of read('pom.xml').matchAll(/<dependency>[\s\S]*?<groupId>([^<]+)<\/groupId>[\s\S]*?<artifactId>([^<]+)<\/artifactId>(?:[\s\S]*?<version>([^<]+)<\/version>)?[\s\S]*?<\/dependency>/g)) deps.push({ name: `${m[1]}:${m[2]}`, version: m[3] || '*', ecosystem: 'maven', dev: false, source: 'pom.xml' });
  }
  return deps;
}

const tick = () => new Promise((r) => setImmediate(r));

export async function indexRepository(rootPath, onProgress = () => {}) {
  const root = path.resolve(rootPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`Folder not found: ${rootPath}`);
  }
  const started = Date.now();
  onProgress({ stage: 'scanning', processed: 0, total: 0 });
  const relFiles = walk(root);
  const fileSet = new Set(relFiles);
  const files = [];
  const symbols = [];
  const routes = [];
  const entryPoints = [];
  const skipped = [];
  const issues = [];
  const mountsByFile = {};
  const importsByFile = {};

  for (let n = 0; n < relFiles.length; n++) {
    const rel = relFiles[n];
    if (n % 20 === 0) {
      onProgress({ stage: 'parsing', processed: n, total: relFiles.length, file: rel });
      await tick();
    }
    const abs = path.join(root, rel);
    const size = fs.statSync(abs).size;
    if (size > MAX_BYTES) {
      skipped.push({ path: rel, reason: 'larger than 512 KB' });
      continue;
    }
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) {
      skipped.push({ path: rel, reason: 'binary file' });
      continue;
    }
    const lines = splitLines(buf.toString('utf8'));
    const language = langOf(rel);
    let parsed = { symbols: [], routes: [], entryPoints: [], imports: {}, mounts: [] };
    if (language === 'JavaScript' || language === 'TypeScript') parsed = parseJs(rel, lines.join('\n'), fileSet);
    else if (language === 'Python') {
      parsed = parsePy(rel, lines);
      for (const [k, v] of Object.entries(parsed.imports)) parsed.imports[k] = resolvePyImport(rel, v, fileSet) || v;
    } else if (HEURISTIC_LANGS.has(language)) parsed = parseGeneric(rel, lines, language);
    if (parsed.error) skipped.push({ path: rel, reason: `parse error: ${parsed.error}` });
    issues.push(...scanIssues(rel, lines, language));

    for (const s of parsed.symbols) {
      s.rangeHash = rangeHash(lines, s.startLine, s.endLine);
      if (s.docStart) s.docHash = rangeHash(lines, s.docStart, s.docEnd);
      for (const c of s.calls) c.lineHash = rangeHash(lines, c.line, c.line);
      symbols.push(s);
    }
    routes.push(...parsed.routes.map((r) => ({ ...r, rangeHash: rangeHash(lines, r.line, r.endLine) })));
    entryPoints.push(...parsed.entryPoints.map((e) => ({ ...e, rangeHash: rangeHash(lines, e.line, e.endLine) })));
    mountsByFile[rel] = parsed.mounts;
    importsByFile[rel] = parsed.imports;
    const cx = parsed.symbols.filter((x) => x.kind !== 'class').map((x) => x.complexity || 1);
    files.push({
      path: rel,
      language,
      lines: lines.length,
      size,
      hash: hash(lines.join('\n')),
      symbolCount: parsed.symbols.length,
      isTest: /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.\w+$|_test\.\w+$|^test_/.test(rel),
      isCode: language !== 'Other' && !DATA_LANGS.has(language),
      complexityMax: cx.length ? Math.max(...cx) : 0,
      complexityAvg: cx.length ? Math.round((cx.reduce((a, b) => a + b, 0) / cx.length) * 10) / 10 : 0,
      imports: Object.fromEntries(Object.entries(parsed.imports).filter(([k]) => /^[A-Za-z_]\w*$/.test(k))),
    });
  }
  onProgress({ stage: 'linking', processed: relFiles.length, total: relFiles.length });

  for (const [file, mounts] of Object.entries(mountsByFile)) {
    for (const m of mounts) {
      const target = importsByFile[file]?.[m.localName];
      if (!target || !fileSet.has(target)) continue;
      for (const r of routes) {
        if (r.file === target && !r.mounted) {
          r.fullPath = (m.prefix + (r.path === '/' ? '' : r.path)).replace(/\/+/g, '/');
          r.mountedAt = { file, line: m.line };
          r.mounted = true;
        }
      }
    }
  }
  for (const r of routes) if (!r.fullPath) r.fullPath = r.path;

  if (fileSet.has('package.json')) {
    try {
      const pkgText = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
      const pkgLines = splitLines(pkgText);
      const pkg = JSON.parse(pkgText);
      const lineOf = (needle) => Math.max(1, pkgLines.findIndex((l) => l.includes(needle)) + 1);
      if (pkg.main) {
        const ln = lineOf('"main"');
        entryPoints.push({ kind: 'manifest', label: `package.json "main" points to ${pkg.main}`, file: 'package.json', line: ln, endLine: ln, rangeHash: rangeHash(pkgLines, ln, ln) });
      }
      for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
        const ln = lineOf(`"${name}"`);
        entryPoints.push({ kind: 'script', label: `npm run ${name} → ${cmd}`, file: 'package.json', line: ln, endLine: ln, rangeHash: rangeHash(pkgLines, ln, ln) });
      }
    } catch {
      /* ignore invalid package.json */
    }
  }

  const languages = {};
  for (const f of files) if (f.language !== 'Other') languages[f.language] = (languages[f.language] || 0) + 1;
  const linesByLanguage = {};
  for (const f of files) if (f.language !== 'Other') linesByLanguage[f.language] = (linesByLanguage[f.language] || 0) + f.lines;
  const codeFiles = files.filter((f) => f.isCode);
  const fnSyms = symbols.filter((s) => s.kind !== 'class');

  issues.push(...symbolIssues(symbols));
  const dependencies = readDependencies(root, fileSet);
  const manifestLines = {};
  for (const d of dependencies) {
    if (!manifestLines[d.source]) manifestLines[d.source] = splitLines(fs.readFileSync(path.join(root, d.source), 'utf8'));
    const ml = manifestLines[d.source];
    const shortName = d.name.split(':').pop();
    d.line = Math.max(1, ml.findIndex((l) => l.includes(shortName)) + 1);
    d.rangeHash = rangeHash(ml, d.line, d.line);
  }

  return {
    rootPath: root,
    files,
    symbols,
    routes,
    entryPoints,
    skipped,
    issues,
    dependencies,
    git: readGitInfo(root),
    stats: {
      files: files.length,
      sourceFiles: codeFiles.length,
      testFiles: files.filter((f) => f.isTest).length,
      totalLines: files.reduce((n, f) => n + f.lines, 0),
      codeLines: codeFiles.reduce((n, f) => n + f.lines, 0),
      symbols: symbols.length,
      functions: fnSyms.length,
      classes: symbols.length - fnSyms.length,
      calls: symbols.reduce((n, s) => n + s.calls.length, 0),
      routes: routes.length,
      entryPoints: entryPoints.length,
      languages,
      linesByLanguage,
      avgComplexity: fnSyms.length ? Math.round((fnSyms.reduce((n, s) => n + (s.complexity || 1), 0) / fnSyms.length) * 10) / 10 : 0,
      maxComplexity: fnSyms.length ? Math.max(...fnSyms.map((s) => s.complexity || 1)) : 0,
      skipped: skipped.length,
      durationMs: Date.now() - started,
    },
  };
}
