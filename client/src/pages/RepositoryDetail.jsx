import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, LayoutGrid, History, BookOpen, Network, AlertTriangle, Package, Download, RefreshCw, MessageSquareText, Sparkles, GitBranch, CheckCircle2, XCircle, FileCode2, Route, Play, Pencil } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { api, download, saveText } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { num, ms, timeAgo, langColor, pct } from '../lib/format.js';
import { Button, Card, CardHeader, Tabs, Stat, Badge, StatusBadge, Spinner, Empty, Segmented, Modal } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';
import Mermaid from '../components/Mermaid.jsx';

const tooltipStyle = { background: '#1b202b', border: '1px solid #323a4c', borderRadius: 8, fontSize: 12 };
const SEV_TONE = { high: 'bad', medium: 'warn', low: 'neutral', info: 'neutral' };

function Overview({ repoId }) {
  const [o, setO] = useState(null);
  useEffect(() => {
    api.overview(repoId).then(setO).catch(() => setO(false));
  }, [repoId]);
  if (o === null) return <Spinner label="Loading overview…" />;
  if (!o) return <p className="text-fg-3">Overview unavailable.</p>;
  const s = o.repo.stats;
  const langs = Object.entries(s.linesByLanguage || {}).sort((a, b) => b[1] - a[1]).map(([language, lines]) => ({ language, lines }));
  const cx = o.complexity;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Files" value={num(s.files)} sub={`${num(s.sourceFiles)} source · ${num(s.testFiles || 0)} tests`} />
        <Stat label="Lines of code" value={num(s.codeLines)} sub={`${num(s.totalLines)} total lines`} />
        <Stat label="Functions / classes" value={`${num(s.functions ?? s.symbols)} / ${num(s.classes || 0)}`} sub={`${num(s.calls)} call sites`} />
        <Stat label="Avg complexity" value={s.avgComplexity} tone={s.avgComplexity > 8 ? 'warn' : undefined} sub={`max ${s.maxComplexity} · ${pct(cx.documentedRatio)} documented`} />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader title="Lines by language" />
          <div className="h-56 px-3 pb-3">
            <ResponsiveContainer>
              <BarChart data={langs} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="language" stroke="#a7afc0" fontSize={12} tickLine={false} axisLine={false} width={90} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#1b202b' }} />
                <Bar dataKey="lines" radius={[0, 4, 4, 0]}>{langs.map((l) => <Cell key={l.language} fill={langColor(l.language)} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Function complexity" subtitle="Cyclomatic complexity distribution" />
          <div className="h-56 px-3 pb-3">
            <ResponsiveContainer>
              <BarChart data={Object.entries(cx.buckets).map(([name, value]) => ({ name, value }))}>
                <XAxis dataKey="name" stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} width={30} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#1b202b' }} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>{['#34c77b', '#7c5cff', '#f0b24a', '#f2667a'].map((c) => <Cell key={c} fill={c} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader title="Entry points" icon={Play} />
          <ul className="px-5 pb-4 space-y-2">
            {(o.repo.entryPoints || []).length === 0 && <li className="text-sm text-fg-3">None detected.</li>}
            {(o.repo.entryPoints || []).slice(0, 10).map((e, i) => (
              <li key={i} className="flex items-start gap-2 text-[13px]">
                <Badge tone="accent" className="shrink-0">{e.kind}</Badge>
                <span className="flex-1">{e.label}</span>
                <Link className="font-mono text-[11.5px] text-accent-2 hover:underline whitespace-nowrap" to={`/explorer?file=${encodeURIComponent(e.file)}&line=${e.line}`}>{e.file}:{e.line}</Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Complexity hotspots" icon={AlertTriangle} />
          <ul className="px-5 pb-4 space-y-2">
            {cx.topFunctions.slice(0, 8).map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-[13px]">
                <code className="code-inline">{f.name}</code>
                <Link className="font-mono text-[11.5px] text-fg-3 hover:text-accent-2 truncate flex-1" to={`/explorer?file=${encodeURIComponent(f.file)}&line=${f.startLine}`}>{f.file}:{f.startLine}</Link>
                <Badge tone={f.complexity > 15 ? 'bad' : f.complexity > 8 ? 'warn' : 'neutral'}>cx {f.complexity}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card>
        <CardHeader title="HTTP routes" icon={Route} subtitle={`${(o.repo.routes || []).length} registered`} />
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <tbody className="divide-y divide-line">
              {(o.repo.routes || []).slice(0, 40).map((r, i) => (
                <tr key={i}>
                  <td className="px-5 py-2"><Badge tone={r.method === 'GET' ? 'ok' : r.method === 'DELETE' ? 'bad' : 'accent'}>{r.method}</Badge></td>
                  <td className="py-2 font-mono">{r.fullPath}</td>
                  <td className="py-2 text-fg-2">{r.handlers.join(' → ') || 'inline'}</td>
                  <td className="py-2 pr-5 text-right"><Link className="font-mono text-[11.5px] text-accent-2 hover:underline" to={`/explorer?file=${encodeURIComponent(r.file)}&line=${r.line}`}>{r.file}:{r.line}</Link></td>
                </tr>
              ))}
              {(o.repo.routes || []).length === 0 && <tr><td className="px-5 py-3 text-fg-3">No HTTP routes detected.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Architecture({ repo }) {
  const [a, setA] = useState(null);
  const [svg, setSvg] = useState(null);
  useEffect(() => {
    api.architecture(repo.id).then(setA).catch(() => setA(false));
  }, [repo.id, repo.indexedAt]);
  if (a === null) return <Spinner label="Generating architecture diagram…" />;
  if (!a) return <p className="text-fg-3">Unavailable.</p>;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Architecture diagram"
          subtitle="Folders as modules; arrows show imports and resolved calls (with counts). Generated from the index."
          actions={
            <>
              <Button size="sm" icon={Download} disabled={!svg} onClick={() => saveText(`${repo.name}-architecture.svg`, svg, 'image/svg+xml')}>SVG</Button>
              <Button size="sm" icon={Download} onClick={() => download(`/repos/${repo.id}/export/diagram.mmd`)}>Mermaid</Button>
              <Button size="sm" variant="primary" icon={Download} onClick={() => download(`/repos/${repo.id}/export/architecture.md`)}>Architecture report</Button>
            </>
          }
        />
        <div className="px-5 pb-5"><Mermaid chart={a.mermaid} onSvg={setSvg} /></div>
      </Card>
      <Card>
        <CardHeader title="Modules" />
        <div className="overflow-x-auto pb-2">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-xs text-fg-3"><th className="px-5 py-2 font-medium">Module</th><th className="font-medium">Files</th><th className="font-medium">Symbols</th><th className="font-medium">Lines</th><th className="font-medium">Depends on</th><th className="font-medium pr-5">Used by</th></tr></thead>
            <tbody className="divide-y divide-line">
              {a.graph.nodes.sort((x, y) => y.files - x.files).map((n) => (
                <tr key={n.id}><td className="px-5 py-2 font-mono">{n.label}</td><td>{n.files}</td><td>{n.symbols}</td><td>{num(n.lines)}</td><td>{n.outDegree}</td><td className="pr-5">{n.inDegree}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Onboarding({ repo, aiConfigured }) {
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();
  const load = async (ai) => {
    setBusy(ai);
    try {
      setDoc(await api.onboarding(repo.id, ai));
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo.id, repo.indexedAt]);
  return (
    <Card>
      <CardHeader
        title="Repository onboarding guide"
        subtitle={doc ? `Generated by ${doc.engine === 'index' ? 'the code index (every fact links to a file)' : doc.engine}` : 'Generating…'}
        icon={BookOpen}
        actions={
          <>
            <Button size="sm" icon={Sparkles} onClick={() => load(true)} loading={busy === true} disabled={!aiConfigured} title={aiConfigured ? '' : 'Configure an AI provider in Settings'}>Rewrite with AI</Button>
            <Button size="sm" variant="primary" icon={Download} disabled={!doc} onClick={() => saveText(`${repo.name}-onboarding.md`, doc.markdown, 'text/markdown')}>Download .md</Button>
          </>
        }
      />
      <div className="px-6 pb-6 max-w-4xl">{doc ? <Markdown content={doc.markdown} /> : <Spinner label="Generating guide…" />}</div>
    </Card>
  );
}

function Issues({ repoId }) {
  const [issues, setIssues] = useState(null);
  const [sev, setSev] = useState('all');
  useEffect(() => {
    api.issues(repoId).then((r) => setIssues(r.issues)).catch(() => setIssues([]));
  }, [repoId]);
  if (!issues) return <Spinner label="Loading findings…" />;
  const shown = sev === 'all' ? issues : issues.filter((i) => i.severity === sev);
  const counts = issues.reduce((m, i) => ({ ...m, [i.severity]: (m[i.severity] || 0) + 1 }), {});
  return (
    <Card>
      <CardHeader title="Static-analysis findings" subtitle="Pattern rules: empty catch, bare except, eval, hard-coded secrets, SQL concatenation, disabled TLS, loose equality, debug logs, TODOs, very complex or long functions." icon={AlertTriangle}
        actions={<Segmented value={sev} onChange={setSev} options={[{ value: 'all', label: `All ${issues.length}` }, ...['high', 'medium', 'low', 'info'].filter((s) => counts[s]).map((s) => ({ value: s, label: `${s} ${counts[s]}` }))]} />} />
      {shown.length === 0 ? <Empty icon={CheckCircle2} title="No findings">None of the rules matched. That doesn't prove the code is bug-free.</Empty> : (
        <ul className="divide-y divide-line">
          {shown.map((i) => (
            <li key={i.id} className="px-5 py-3 flex items-start gap-3">
              <Badge tone={SEV_TONE[i.severity]} className="shrink-0 mt-0.5 uppercase">{i.severity}</Badge>
              <div className="min-w-0 flex-1">
                <div className="text-[13px]">{i.message.replace(/`/g, '')}</div>
                <code className="block font-mono text-[11.5px] text-fg-3 truncate mt-0.5">{i.excerpt}</code>
              </div>
              <Link className="font-mono text-[11.5px] text-accent-2 hover:underline whitespace-nowrap" to={`/explorer?file=${encodeURIComponent(i.file)}&line=${i.line}`}>{i.file}:{i.line}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Dependencies({ repo }) {
  const deps = repo.dependencies || [];
  return (
    <Card>
      <CardHeader title="Declared dependencies" subtitle="From package.json, requirements.txt, go.mod and pom.xml" icon={Package} />
      {deps.length === 0 ? <Empty icon={Package} title="No manifest dependencies found" /> : (
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-xs text-fg-3"><th className="px-5 py-2 font-medium">Package</th><th className="font-medium">Version</th><th className="font-medium">Ecosystem</th><th className="font-medium">Type</th><th className="font-medium pr-5 text-right">Declared in</th></tr></thead>
          <tbody className="divide-y divide-line">
            {deps.map((d) => (
              <tr key={`${d.source}:${d.name}`}><td className="px-5 py-2 font-mono">{d.name}</td><td className="font-mono text-fg-2">{d.version}</td><td>{d.ecosystem}</td><td>{d.dev ? <Badge>dev</Badge> : <Badge tone="accent">runtime</Badge>}</td><td className="pr-5 text-right"><Link className="font-mono text-[11.5px] text-accent-2 hover:underline" to={`/explorer?file=${encodeURIComponent(d.source)}&line=${d.line}`}>{d.source}:{d.line}</Link></td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function HistoryTab({ repo }) {
  const [runs, setRuns] = useState(null);
  useEffect(() => {
    api.history(repo.id).then((r) => setRuns(r.runs)).catch(() => setRuns([]));
  }, [repo.id, repo.indexedAt]);
  if (!runs) return <Spinner label="Loading history…" />;
  return (
    <Card>
      <CardHeader title="Indexing history" subtitle="Every index run, with timing and what changed since the previous run" icon={History} />
      {runs.length === 0 ? <Empty icon={History} title="No runs yet" /> : (
        <ol className="px-5 pb-5 space-y-3 relative">
          {runs.map((r) => (
            <li key={r.id} className="flex gap-3">
              <div className={`w-8 h-8 shrink-0 rounded-full grid place-items-center ${r.status === 'success' ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad'}`}>{r.status === 'success' ? <CheckCircle2 size={15} /> : <XCircle size={15} />}</div>
              <div className="flex-1 card px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <strong>{r.trigger === 'initial' ? 'Initial index' : 'Re-index'}</strong>
                  <span className="text-fg-3">{new Date(r.startedAt).toLocaleString()} · {ms(r.durationMs)}</span>
                  {r.commit && <Badge><GitBranch size={10} />{r.commit}</Badge>}
                </div>
                {r.status === 'success' ? (
                  <div className="text-xs text-fg-2 mt-1">
                    {num(r.stats.files)} files · {num(r.stats.symbols)} symbols · {num(r.stats.calls)} calls · {num(r.stats.issues || 0)} findings
                    {r.changes && <span className="text-fg-3"> · changes since previous run: <span className="text-ok">+{r.changes.added}</span> <span className="text-warn">~{r.changes.modified}</span> <span className="text-bad">−{r.changes.removed}</span></span>}
                  </div>
                ) : <div className="text-xs text-bad mt-1">{r.error}</div>}
                {r.changes?.sample?.length > 0 && <div className="text-[11.5px] font-mono text-fg-3 mt-1 truncate">{r.changes.sample.join(', ')}</div>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export default function RepositoryDetail() {
  const { id } = useParams();
  const { repos, selectRepo, watchJob, refreshRepos, jobs, toast } = useApp();
  const [repo, setRepo] = useState(null);
  const [tab, setTab] = useState('overview');
  const [aiConfigured, setAiConfigured] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const navigate = useNavigate();
  const summary = repos.find((r) => r.id === id);

  useEffect(() => {
    api.repo(id).then((r) => setRepo(r.repo)).catch((e) => { toast(e.message, 'error'); navigate('/repositories'); });
    api.settings().then((s) => setAiConfigured(!!s.effectiveAi)).catch(() => {});
  }, [id, summary?.indexedAt, summary?.status, navigate, toast]);

  if (!repo) return <div className="p-8"><Spinner label="Loading repository…" /></div>;
  const job = jobs.find((j) => j.repoId === id && j.status === 'running');

  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <Link to="/repositories" className="inline-flex items-center gap-1 text-sm text-fg-3 hover:text-fg mb-4"><ArrowLeft size={14} /> Repositories</Link>
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight truncate">{repo.name}</h1>
            <button className="text-fg-3 hover:text-fg" onClick={() => setRenaming(repo.name)} aria-label="Rename"><Pencil size={14} /></button>
            <StatusBadge status={job ? 'indexing' : repo.status} />
          </div>
          <div className="text-fg-3 text-sm mt-1 font-mono truncate">{repo.github?.url || repo.rootPath}</div>
          {repo.github?.description && <p className="text-fg-2 text-sm mt-1">{repo.github.description}</p>}
          <div className="text-xs text-fg-3 mt-1">{repo.indexedAt ? `Indexed ${timeAgo(repo.indexedAt)}` : 'Not indexed yet'}{repo.git?.branch ? ` · ${repo.git.branch}${repo.git.commit ? `@${repo.git.commit}` : ''}` : ''}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={RefreshCw} disabled={!!job} onClick={async () => { try { const r = await api.reindex(repo.id); watchJob(r.job.id); await refreshRepos(); } catch (e) { toast(e.message, 'error'); } }}>Re-index</Button>
          <Button icon={FileCode2} disabled={!repo.indexedAt} onClick={() => { selectRepo(repo.id); navigate('/explorer'); }}>Explore code</Button>
          <Button variant="primary" icon={MessageSquareText} disabled={!repo.indexedAt} onClick={() => { selectRepo(repo.id); navigate('/ask'); }}>Ask questions</Button>
        </div>
      </div>

      {!repo.indexedAt ? (
        <Card><Empty icon={RefreshCw} title={repo.status === 'error' ? 'Indexing failed' : 'Indexing in progress'}>{repo.lastError || job?.message || 'Please wait…'}</Empty></Card>
      ) : (
        <>
          <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[
            { id: 'overview', label: 'Overview', icon: LayoutGrid },
            { id: 'architecture', label: 'Architecture', icon: Network },
            { id: 'onboarding', label: 'Onboarding guide', icon: BookOpen },
            { id: 'issues', label: 'Issues', icon: AlertTriangle, count: repo.stats?.issues || 0 },
            { id: 'deps', label: 'Dependencies', icon: Package, count: (repo.dependencies || []).length },
            { id: 'history', label: 'History', icon: History },
          ]} />
          {tab === 'overview' && <Overview repoId={repo.id} />}
          {tab === 'architecture' && <Architecture repo={repo} />}
          {tab === 'onboarding' && <Onboarding repo={repo} aiConfigured={aiConfigured} />}
          {tab === 'issues' && <Issues repoId={repo.id} />}
          {tab === 'deps' && <Dependencies repo={repo} />}
          {tab === 'history' && <HistoryTab repo={repo} />}
          <div className="mt-6 flex gap-2">
            <Button size="sm" icon={Download} onClick={() => download(`/repos/${repo.id}/export/index.json`).catch((e) => toast(e.message, 'error'))}>Export index (JSON)</Button>
          </div>
        </>
      )}

      <Modal open={renaming !== null} onClose={() => setRenaming(null)} title="Rename repository"
        footer={<><Button onClick={() => setRenaming(null)}>Cancel</Button><Button variant="primary" onClick={async () => { try { await api.renameRepo(repo.id, renaming); setRepo({ ...repo, name: renaming }); await refreshRepos(); setRenaming(null); } catch (e) { toast(e.message, 'error'); } }}>Save</Button></>}>
        <input className="input" value={renaming || ''} onChange={(e) => setRenaming(e.target.value)} autoFocus aria-label="Repository name" />
      </Modal>
    </div>
  );
}
