import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Folder, FolderOpen, FileCode2, Search, Braces, ChevronRight, ChevronDown, Network, GitFork, Code2, Sparkles, ArrowUpRight, ArrowDownRight, Box, AlertTriangle, Route, Download, X, FolderGit2, Workflow } from 'lucide-react';
import { api, download } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { langColor, num } from '../lib/format.js';
import { Button, Empty, Spinner, Tabs, Badge, Segmented, IconButton, cx } from '../components/ui.jsx';
import CodeViewer from '../components/CodeViewer.jsx';
import GraphView, { groupColor } from '../components/GraphView.jsx';
import Mermaid from '../components/Mermaid.jsx';
import Markdown from '../components/Markdown.jsx';

function buildTree(files) {
  const root = { name: '', path: '', dirs: {}, files: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root;
    parts.slice(0, -1).forEach((p, i) => {
      node.dirs[p] = node.dirs[p] || { name: p, path: parts.slice(0, i + 1).join('/'), dirs: {}, files: [] };
      node = node.dirs[p];
    });
    node.files.push(f);
  }
  return root;
}

function TreeNode({ node, depth, open, toggle, selected, onFile }) {
  const dirs = Object.values(node.dirs).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      {dirs.map((d) => {
        const isOpen = open.has(d.path);
        return (
          <div key={d.path}>
            <button className="w-full flex items-center gap-1.5 py-1 pr-2 rounded hover:bg-panel text-fg-2 text-[13px]" style={{ paddingLeft: depth * 12 + 6 }} onClick={() => toggle(d.path)}>
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {isOpen ? <FolderOpen size={14} className="text-accent-2" /> : <Folder size={14} className="text-fg-3" />}
              <span className="truncate">{d.name}</span>
            </button>
            {isOpen && <TreeNode node={d} depth={depth + 1} open={open} toggle={toggle} selected={selected} onFile={onFile} />}
          </div>
        );
      })}
      {node.files.map((f) => (
        <button key={f.path} onClick={() => onFile(f.path)} className={cx('w-full flex items-center gap-1.5 py-1 pr-2 rounded text-[13px]', selected === f.path ? 'bg-accent/15 text-white' : 'text-fg-2 hover:bg-panel hover:text-fg')} style={{ paddingLeft: depth * 12 + 25 }} title={f.path}>
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: langColor(f.language) }} />
          <span className="truncate flex-1 text-left">{f.path.split('/').pop()}</span>
          {f.issues > 0 && <AlertTriangle size={11} className="text-warn shrink-0" />}
          {f.symbols > 0 && <span className="text-[10.5px] text-fg-3">{f.symbols}</span>}
        </button>
      ))}
    </>
  );
}

function SymbolPanel({ repoId, symbolId, onSelect, onOpenFile, onClose }) {
  const [d, setD] = useState(null);
  const [exp, setExp] = useState(null);
  const [explaining, setExplaining] = useState(false);
  const { toast } = useApp();
  useEffect(() => {
    setD(null);
    setExp(null);
    api.symbol(repoId, symbolId).then(setD).catch((e) => toast(e.message, 'error'));
  }, [repoId, symbolId, toast]);
  if (!d) return <Spinner label="Loading symbol…" className="p-4" />;
  const s = d.symbol;
  const Row = ({ items, icon: Icon, title, empty }) => (
    <div>
      <div className="text-xs font-medium text-fg-2 mb-1.5 flex items-center gap-1.5"><Icon size={13} /> {title} ({items.length})</div>
      {items.length === 0 ? <div className="text-xs text-fg-3">{empty}</div> : (
        <ul className="space-y-0.5">
          {items.slice(0, 25).map((x) => (
            <li key={`${x.id}:${x.line}`}>
              <button className="w-full text-left flex items-center gap-2 px-2 py-1 rounded hover:bg-panel-2 text-[12.5px]" onClick={() => onSelect(x)}>
                <code className="text-[#c9bcff] truncate">{x.name}</code>
                <span className="text-[11px] text-fg-3 truncate flex-1">{x.file.split('/').pop()}:{x.line || x.startLine}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <code className="text-base font-semibold text-white">{s.name}</code>
            <Badge tone="accent">{s.kind}</Badge>
            <Badge tone={s.complexity > 15 ? 'bad' : s.complexity > 8 ? 'warn' : 'neutral'}>complexity {s.complexity}</Badge>
            {s.heuristic && <Badge title="Parsed with the heuristic parser for this language">heuristic</Badge>}
          </div>
          <button className="font-mono text-[11.5px] text-fg-3 hover:text-accent-2 mt-1" onClick={() => onOpenFile(s.file, s.startLine, s.endLine)}>{s.file}:{s.startLine}–{s.endLine}</button>
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </div>
      {s.params?.length > 0 && <div className="text-[12.5px] text-fg-2">Parameters: {s.params.map((p) => <code key={p} className="code-inline mr-1">{p}</code>)}</div>}
      {s.doc ? <p className="text-[13px] text-fg-2 border-l-2 border-accent/50 pl-3">{s.doc}</p> : <p className="text-xs text-fg-3">No documentation comment.</p>}
      {d.routes.length > 0 && (
        <div className="space-y-1">
          {d.routes.map((r, i) => <div key={i} className="text-[12.5px] flex items-center gap-2"><Route size={13} className="text-fg-3" /><Badge tone="accent">{r.method}</Badge><code>{r.fullPath}</code></div>)}
        </div>
      )}
      <Row items={d.callers} icon={ArrowUpRight} title="Called by" empty="No callers found in the index." />
      <Row items={d.callees} icon={ArrowDownRight} title="Calls" empty="Calls no other indexed functions." />
      {d.external.length > 0 && (
        <div>
          <div className="text-xs font-medium text-fg-2 mb-1.5 flex items-center gap-1.5"><Box size={13} /> External calls</div>
          <div className="flex flex-wrap gap-1">{d.external.map((x) => <code key={x} className="code-inline text-[11px]">{x}</code>)}</div>
        </div>
      )}
      <div className="pt-2 border-t border-line">
        <Button size="sm" variant="primary" icon={Sparkles} loading={explaining} onClick={async () => {
          setExplaining(true);
          try { setExp(await api.explain(repoId, { symbolId })); } catch (e) { toast(e.message, 'error'); } finally { setExplaining(false); }
        }}>Explain this code</Button>
        {exp && (
          <div className="mt-3 card p-3 bg-ink-2">
            <div className="text-[11px] text-fg-3 mb-1">{exp.engine === 'ai' ? `AI · ${exp.model}` : 'Index engine'}</div>
            <Markdown content={exp.content} sources={exp.sources || (exp.source ? [exp.source] : [])} onCite={(c) => onOpenFile(c.file, c.startLine, c.endLine)} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function Explorer() {
  const { activeRepo, toast } = useApp();
  const [params, setParams] = useSearchParams();
  const [files, setFiles] = useState(null);
  const [open, setOpen] = useState(new Set());
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [file, setFile] = useState(null);
  const [hl, setHl] = useState(null);
  const [symbolId, setSymbolId] = useState(null);
  const [view, setView] = useState('code');
  const [level, setLevel] = useState('folder');
  const [graph, setGraph] = useState(null);
  const [calls, setCalls] = useState(null);
  const [arch, setArch] = useState(null);
  const repoId = activeRepo?.id;

  useEffect(() => {
    if (!repoId || !activeRepo?.indexedAt) return;
    setFiles(null);
    setFile(null);
    setSymbolId(null);
    setGraph(null);
    setArch(null);
    api.tree(repoId).then((r) => {
      setFiles(r.files);
      const top = new Set(r.files.map((f) => f.path.split('/')[0]).filter((x, i, a) => a.indexOf(x) === i && r.files.some((f) => f.path.startsWith(`${x}/`))));
      setOpen(top);
    }).catch((e) => toast(e.message, 'error'));
  }, [repoId, activeRepo?.indexedAt, toast]);

  const openFile = (path, start, end) => {
    setView('code');
    setHl(start ? { start, end: end || start } : null);
    const parts = path.split('/');
    setOpen((o) => new Set([...o, ...parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))]));
    if (file?.path === path) return;
    setFile({ path, loading: true });
    api.file(repoId, path).then(setFile).catch((e) => { toast(e.message, 'error'); setFile(null); });
  };

  // deep links: /explorer?file=…&line=…
  useEffect(() => {
    const f = params.get('file');
    if (f && files) {
      const line = Number(params.get('line')) || null;
      openFile(f, line, line);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, files]);

  useEffect(() => {
    if (!query.trim() || !repoId) return setResults(null);
    const t = setTimeout(() => api.search(repoId, query.trim(), 'all').then(setResults).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [query, repoId]);

  useEffect(() => {
    if (view === 'modules' && repoId) api.moduleGraph(repoId, level, 70).then(setGraph).catch((e) => toast(e.message, 'error'));
  }, [view, level, repoId, activeRepo?.indexedAt, toast]);
  useEffect(() => {
    if (view === 'calls' && symbolId) api.callGraph(repoId, symbolId, 2).then(setCalls).catch((e) => toast(e.message, 'error'));
  }, [view, symbolId, repoId, toast]);
  useEffect(() => {
    if (view === 'arch' && repoId && !arch) api.architecture(repoId).then(setArch).catch((e) => toast(e.message, 'error'));
  }, [view, repoId, arch, toast]);

  const tree = useMemo(() => (files ? buildTree(files) : null), [files]);
  const toggle = (p) => setOpen((o) => { const n = new Set(o); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const selectSymbol = (s) => {
    setSymbolId(s.id);
    if (view === 'code' || view === 'modules') openFile(s.file, s.startLine, s.endLine);
  };
  const markers = useMemo(() => Object.fromEntries((file?.issues || []).map((i) => [i.line, i.severity])), [file]);

  if (!activeRepo) return <div className="p-8"><Empty icon={FolderGit2} title="No repository selected" action={<Link to="/repositories"><Button variant="primary">Add a repository</Button></Link>}>Index a repository to explore it.</Empty></div>;
  if (!activeRepo.indexedAt) return <div className="p-8"><Empty icon={FolderGit2} title={`${activeRepo.name} is still indexing`} /></div>;

  const groups = graph ? [...new Set(graph.nodes.map((n) => n.group))] : [];

  return (
    <div className="h-full grid lg:grid-cols-[270px_minmax(0,1fr)] xl:grid-cols-[270px_minmax(0,1fr)_340px]">
      <aside className="hidden lg:flex flex-col border-r border-line bg-ink-2 min-h-0">
        <div className="p-3 border-b border-line">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
            <input className="input pl-7 py-1.5 text-[13px]" placeholder="Search files, symbols, text…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search code" />
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {!files && <Spinner label="Loading files…" className="p-2" />}
          {results ? (
            <div className="space-y-3 text-[13px]">
              {results.symbols.length > 0 && <div><div className="text-[11px] uppercase tracking-wider text-fg-3 px-2 mb-1">Symbols</div>{results.symbols.map((s) => (
                <button key={s.id} className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-panel text-left" onClick={() => selectSymbol(s)}><Braces size={12} className="text-accent-2 shrink-0" /><code className="truncate text-[12.5px]">{s.name}</code><span className="text-[11px] text-fg-3 truncate">{s.file.split('/').pop()}</span></button>
              ))}</div>}
              {results.files.length > 0 && <div><div className="text-[11px] uppercase tracking-wider text-fg-3 px-2 mb-1">Files</div>{results.files.map((f) => (
                <button key={f.path} className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-panel text-left" onClick={() => openFile(f.path)}><FileCode2 size={12} className="text-fg-3 shrink-0" /><span className="truncate">{f.path}</span></button>
              ))}</div>}
              {results.text.length > 0 && <div><div className="text-[11px] uppercase tracking-wider text-fg-3 px-2 mb-1">Text matches</div>{results.text.map((t, i) => (
                <button key={i} className="w-full text-left px-2 py-1 rounded hover:bg-panel" onClick={() => openFile(t.file, t.line, t.line)}><div className="text-[11px] text-fg-3 truncate">{t.file}:{t.line}</div><code className="block truncate text-[11.5px] text-fg-2">{t.excerpt}</code></button>
              ))}</div>}
              {!results.symbols.length && !results.files.length && !results.text.length && <p className="text-xs text-fg-3 px-2">No matches.</p>}
            </div>
          ) : tree && <TreeNode node={tree} depth={0} open={open} toggle={toggle} selected={file?.path} onFile={(p) => openFile(p)} />}
        </div>
        <div className="px-3 py-2 border-t border-line text-[11px] text-fg-3">{files ? `${num(files.length)} files · ${num(activeRepo.stats.symbols)} symbols` : ''}</div>
      </aside>

      <section className="flex flex-col min-h-0 min-w-0">
        <div className="px-4 pt-2 flex items-center gap-2 border-b border-line">
          <Tabs value={view} onChange={setView} className="border-0 flex-1" tabs={[
            { id: 'code', label: 'Code', icon: Code2 },
            { id: 'modules', label: 'Module dependencies', icon: Network },
            { id: 'calls', label: 'Call graph', icon: GitFork },
            { id: 'arch', label: 'Architecture', icon: Workflow },
          ]} />
        </div>

        <div className="flex-1 min-h-0 overflow-auto">
          {view === 'code' && (
            !file ? <Empty icon={FileCode2} title="Select a file" className="pt-24">Choose a file from the tree, or search for a file, symbol or text.</Empty>
              : file.loading ? <Spinner label="Opening file…" className="p-6" />
                : (
                  <div className="flex flex-col h-full">
                    <div className="flex items-center gap-2 px-4 py-2 border-b border-line bg-ink-2 text-[12.5px]">
                      <span className="w-2 h-2 rounded-full" style={{ background: langColor(file.language) }} />
                      <span className="font-mono truncate">{file.path}</span>
                      <span className="text-fg-3">· {file.language} · {num(file.lines)} lines · {file.symbols.length} symbols</span>
                      {file.changedSinceIndex && <Badge tone="warn">changed since indexed</Badge>}
                      {file.issues.length > 0 && <Badge tone="warn"><AlertTriangle size={10} /> {file.issues.length}</Badge>}
                    </div>
                    <CodeViewer className="flex-1 py-2" code={file.content} language={file.language} highlight={hl} markers={markers} onLineClick={(n) => setHl({ start: n, end: n })} />
                  </div>
                )
          )}

          {view === 'modules' && (
            <div className="p-4">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <Segmented value={level} onChange={setLevel} options={[{ value: 'folder', label: 'Folders' }, { value: 'file', label: 'Files' }]} />
                <span className="text-xs text-fg-3">{graph ? `${graph.nodes.length} of ${graph.totalNodes} modules · ${graph.edges.length} dependencies (imports + resolved calls)${graph.truncated ? ' · showing the most connected' : ''}` : ''}</span>
              </div>
              {!graph ? <Spinner label="Building graph…" /> : graph.nodes.length === 0 ? <Empty icon={Network} title="No modules found" /> : (
                <GraphView
                  height={560}
                  nodes={graph.nodes.map((n) => ({ id: n.id, label: n.label, sub: `${n.files > 1 ? `${n.files} files · ` : ''}${n.symbols} symbols · in ${n.inDegree} / out ${n.outDegree}`, color: groupColor(n.group, groups), title: n.id }))}
                  edges={graph.edges.map((e) => ({ ...e, weight: e.count + (e.calls || 0), label: level === 'folder' ? String(e.count + (e.calls || 0)) : undefined, color: e.viaCalls && !e.count ? '#4f8cff' : undefined }))}
                  onNodeClick={(n) => (level === 'file' ? openFile(n.id) : setLevel('file'))}
                />
              )}
              <p className="text-xs text-fg-3 mt-2">Click a file to open it. Click a folder to switch to file view. Blue edges are dependencies found only through resolved function calls.</p>
            </div>
          )}

          {view === 'calls' && (
            <div className="p-4">
              {!symbolId ? <Empty icon={GitFork} title="Pick a function" className="pt-16">Select a function from a file, the search box or the symbol panel to see who calls it and what it calls.</Empty>
                : !calls ? <Spinner label="Building call graph…" />
                  : (
                    <>
                      <div className="flex flex-wrap gap-3 text-xs text-fg-3 mb-3">
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-accent" /> selected</span>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#4f8cff]" /> callers</span>
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-ok" /> callees</span>
                        <span>· {calls.nodes.length} functions, {calls.edges.length} calls (2 levels)</span>
                      </div>
                      <GraphView height={540} selectedId={calls.root}
                        nodes={calls.nodes.map((n) => ({ id: n.id, label: n.name, sub: `${n.file.split('/').slice(-2).join('/')}:${n.startLine} · cx ${n.complexity}`, color: n.role === 'root' ? '#7c5cff' : n.role === 'caller' ? '#4f8cff' : '#34c77b', title: `${n.file}:${n.startLine}` }))}
                        edges={calls.edges}
                        onNodeClick={(n) => setSymbolId(n.id)} />
                    </>
                  )}
            </div>
          )}

          {view === 'arch' && (
            <div className="p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs text-fg-3">Generated from folder-level imports and resolved calls. Edge labels show dependency counts.</p>
                <div className="flex gap-2">
                  <Button size="sm" icon={Download} onClick={() => download(`/repos/${repoId}/export/diagram.mmd`)}>Mermaid</Button>
                  <Button size="sm" variant="primary" icon={Download} onClick={() => download(`/repos/${repoId}/export/architecture.md`)}>Export report</Button>
                </div>
              </div>
              <div className="card p-4">{arch ? <Mermaid chart={arch.mermaid} /> : <Spinner label="Generating…" />}</div>
            </div>
          )}
        </div>
      </section>

      <aside className="hidden xl:flex flex-col border-l border-line bg-ink-2 min-h-0 overflow-auto">
        {symbolId ? (
          <SymbolPanel repoId={repoId} symbolId={symbolId} onSelect={selectSymbol} onOpenFile={openFile} onClose={() => setSymbolId(null)} />
        ) : file && !file.loading ? (
          <div className="p-4 space-y-4">
            <div>
              <div className="text-xs font-medium text-fg-2 mb-1.5">Symbols in this file ({file.symbols.length})</div>
              {file.symbols.length === 0 && <div className="text-xs text-fg-3">None.</div>}
              <ul className="space-y-0.5">
                {file.symbols.map((s) => (
                  <li key={s.id}>
                    <button className="w-full text-left flex items-center gap-2 px-2 py-1 rounded hover:bg-panel text-[12.5px]" onClick={() => { setSymbolId(s.id); setHl({ start: s.startLine, end: s.endLine }); }}>
                      <Braces size={12} className={s.kind === 'class' ? 'text-warn' : 'text-accent-2'} />
                      <code className="truncate flex-1">{s.name}</code>
                      <span className="text-[10.5px] text-fg-3">L{s.startLine}</span>
                      {s.complexity > 8 && <Badge tone="warn" className="!px-1.5">{s.complexity}</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-xs font-medium text-fg-2 mb-1.5">Imports ({file.imports.length})</div>
              <ul className="space-y-0.5">
                {file.imports.map((i) => (
                  <li key={i.local} className="text-[12px] flex items-center gap-1.5 px-2">
                    <code className="text-fg-2">{i.local}</code><span className="text-fg-3">←</span>
                    {i.internal ? <button className="font-mono text-accent-2 hover:underline truncate" onClick={() => openFile(i.target)}>{i.target}</button> : <span className="font-mono text-fg-3 truncate">{i.target}</span>}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-xs font-medium text-fg-2 mb-1.5">Imported by ({file.importedBy.length})</div>
              {file.importedBy.length === 0 && <div className="text-xs text-fg-3 px-2">No indexed file imports this one.</div>}
              {file.importedBy.map((p) => <button key={p} className="block font-mono text-[12px] text-accent-2 hover:underline px-2 truncate" onClick={() => openFile(p)}>{p}</button>)}
            </div>
            {file.issues.length > 0 && (
              <div>
                <div className="text-xs font-medium text-fg-2 mb-1.5">Findings ({file.issues.length})</div>
                {file.issues.map((i, k) => (
                  <button key={k} className="w-full text-left text-[12px] px-2 py-1 rounded hover:bg-panel flex gap-2" onClick={() => setHl({ start: i.line, end: i.line })}>
                    <Badge tone={i.severity === 'high' ? 'bad' : i.severity === 'medium' ? 'warn' : 'neutral'} className="shrink-0">{i.severity}</Badge>
                    <span className="text-fg-2">L{i.line}: {i.message.replace(/`/g, '')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 text-sm text-fg-3">Open a file or select a symbol to see its imports, references, callers and callees.</div>
        )}
      </aside>
    </div>
  );
}
