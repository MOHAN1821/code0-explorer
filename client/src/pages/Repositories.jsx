import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, FolderOpen, RefreshCw, Trash2, MessageSquareText, GitBranch, CheckCircle2, AlertTriangle, Search, Star, FileCode2, Eye, Loader2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { num, timeAgo, langColor, ms } from '../lib/format.js';
import { Button, Card, PageHeader, Badge, StatusBadge, Progress, Empty, Modal, Segmented, Github } from '../components/ui.jsx';

function RepoCard({ repo, active, job, onActivate, onReindex, onDelete }) {
  const [fresh, setFresh] = useState(null);
  useEffect(() => {
    if (repo.status === 'ready') api.freshness(repo.id).then(setFresh).catch(() => setFresh(null));
  }, [repo.id, repo.indexedAt, repo.status]);
  const langs = Object.entries(repo.stats?.languages || {}).sort((a, b) => b[1] - a[1]);
  const totalLang = langs.reduce((n, [, c]) => n + c, 0) || 1;
  const indexing = repo.status === 'indexing' || repo.status === 'queued' || job?.status === 'running';
  return (
    <div className={`card p-5 flex flex-col gap-4 transition ${active ? 'border-accent/60 ring-2 ring-accent/15' : 'hover:border-line-2'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {repo.source === 'github' ? <Github size={16} className="text-fg-2 shrink-0" /> : <FolderOpen size={16} className="text-fg-2 shrink-0" />}
            <Link to={`/repositories/${repo.id}`} className="font-semibold text-base truncate hover:text-accent-2">{repo.name}</Link>
            {repo.source === 'sample' && <Badge tone="accent">Sample</Badge>}
            {active && <Badge tone="accent">Active</Badge>}
          </div>
          <div className="font-mono text-[11.5px] text-fg-3 truncate mt-1" title={repo.github?.url || repo.rootPath}>{repo.github?.fullName ? `github.com/${repo.github.fullName}` : repo.rootPath}</div>
        </div>
        <StatusBadge status={indexing ? 'indexing' : repo.status} />
      </div>

      {indexing && job ? (
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-fg-2"><span className="truncate pr-2">{job.message}</span><span>{job.progress}%</span></div>
          <Progress value={job.progress} />
        </div>
      ) : repo.status === 'error' && !repo.stats ? (
        <div className="text-[13px] text-bad bg-bad/10 border border-bad/30 rounded-lg px-3 py-2 flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{repo.lastError}</div>
      ) : repo.stats ? (
        <>
          <div className="grid grid-cols-5 gap-1 bg-ink-2 border border-line rounded-lg py-2.5">
            {[['files', repo.stats.files], ['symbols', repo.stats.symbols], ['calls', repo.stats.calls], ['routes', repo.routeCount], ['issues', repo.stats.issues || 0]].map(([k, v]) => (
              <div key={k} className="text-center">
                <div className={`font-bold text-[17px] ${k === 'issues' && v ? 'text-warn' : ''}`}>{num(v)}</div>
                <div className="text-[11px] text-fg-3">{k}</div>
              </div>
            ))}
          </div>
          <div>
            <div className="flex h-1.5 rounded-full overflow-hidden bg-ink-2">
              {langs.map(([l, n]) => <span key={l} style={{ width: `${(n / totalLang) * 100}%`, background: langColor(l) }} title={`${l}: ${n} files`} />)}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
              {langs.slice(0, 5).map(([l, n]) => (
                <span key={l} className="text-xs text-fg-2 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: langColor(l) }} />{l} <span className="text-fg-3">{n}</span></span>
              ))}
            </div>
          </div>
          <div className="text-[12.5px] flex flex-wrap items-center gap-x-2 gap-y-1">
            {fresh ? fresh.fresh ? <span className="text-ok inline-flex items-center gap-1"><CheckCircle2 size={13} /> Index matches files on disk</span> : <span className="text-warn inline-flex items-center gap-1"><AlertTriangle size={13} /> {fresh.changed.length + fresh.deleted.length} file(s) changed since indexing</span> : <span className="text-fg-3">Checking freshness…</span>}
            <span className="text-fg-3">· indexed {timeAgo(repo.indexedAt)} in {ms(repo.stats.durationMs)}</span>
            {repo.git?.branch && <span className="text-fg-3 inline-flex items-center gap-1">· <GitBranch size={12} />{repo.git.branch}{repo.git.commit ? `@${repo.git.commit}` : ''}</span>}
            {repo.github?.stars !== undefined && <span className="text-fg-3 inline-flex items-center gap-1">· <Star size={12} />{num(repo.github.stars)}</span>}
          </div>
        </>
      ) : (
        <div className="text-sm text-fg-3 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Waiting to start…</div>
      )}

      <div className="flex flex-wrap gap-2 mt-auto">
        <Button size="sm" variant="primary" icon={MessageSquareText} disabled={!repo.stats} onClick={() => onActivate('/ask')}>Ask questions</Button>
        <Button size="sm" icon={FileCode2} disabled={!repo.stats} onClick={() => onActivate('/explorer')}>Explore</Button>
        <Link to={`/repositories/${repo.id}`}><Button size="sm" icon={Eye}>Details</Button></Link>
        <Button size="sm" icon={RefreshCw} onClick={onReindex} disabled={indexing}>Re-index</Button>
        <Button size="sm" variant="danger" icon={Trash2} onClick={onDelete} disabled={indexing}>Remove</Button>
      </div>
    </div>
  );
}

export default function Repositories() {
  const { repos, activeRepoId, selectRepo, refreshRepos, watchJob, jobs, toast } = useApp();
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [gh, setGh] = useState('');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(null);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('all');
  const [confirm, setConfirm] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    refreshRepos().catch(() => {});
  }, [refreshRepos]);

  const start = async (key, fn) => {
    setBusy(key);
    try {
      const r = await fn();
      selectRepo(r.repo.id);
      watchJob(r.job.id);
      await refreshRepos();
      toast(r.existing ? `${r.repo.name} is already added: re-indexing it.` : `Started indexing ${r.repo.name}`, 'info');
      return r;
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return repos.filter((r) => (source === 'all' || r.source === source) && (!q || r.name.toLowerCase().includes(q) || (r.github?.fullName || r.rootPath || '').toLowerCase().includes(q) || Object.keys(r.stats?.languages || {}).some((l) => l.toLowerCase().includes(q))));
  }, [repos, query, source]);

  const jobFor = (id) => jobs.find((j) => j.repoId === id && j.status === 'running');

  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <PageHeader title="Repositories" subtitle="Index a codebase to build its symbol graph, call graph, dependency map and static-analysis findings. Answers are grounded only in what is indexed." />

      <div className="grid lg:grid-cols-3 gap-4 mb-8">
        <Card className="p-5 flex flex-col">
          <div className="w-9 h-9 rounded-lg bg-accent/15 text-accent-2 grid place-items-center mb-3"><Package size={18} /></div>
          <h3 className="font-semibold">Try the sample repository</h3>
          <p className="text-sm text-fg-3 mt-1 mb-4 flex-1">A small Express shop API with routes, middleware, services, repositories and one Python script. Ideal for a quick demo.</p>
          <Button variant="primary" onClick={() => start('sample', api.addSample)} loading={busy === 'sample'} className="self-start">Index sample repo</Button>
        </Card>
        <form className="card p-5 flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); if (path.trim()) start('local', () => api.addLocal(path, name)).then((r) => r && (setPath(''), setName(''))); }}>
          <div className="w-9 h-9 rounded-lg bg-accent/15 text-accent-2 grid place-items-center"><FolderOpen size={18} /></div>
          <h3 className="font-semibold">Index a local project folder</h3>
          <input className="input font-mono text-[12.5px]" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\Users\you\projects\my-app" aria-label="Folder path" />
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name (optional)" aria-label="Display name" />
          <Button type="submit" variant="primary" disabled={!path.trim()} loading={busy === 'local'} className="self-start">Index folder</Button>
        </form>
        <form className="card p-5 flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); if (gh.trim()) start('github', () => api.addGithub(gh, ref)).then((r) => r && (setGh(''), setRef(''))); }}>
          <div className="w-9 h-9 rounded-lg bg-accent/15 text-accent-2 grid place-items-center"><Github size={18} /></div>
          <h3 className="font-semibold">Import from GitHub</h3>
          <input className="input font-mono text-[12.5px]" value={gh} onChange={(e) => setGh(e.target.value)} placeholder="https://github.com/owner/repo" aria-label="GitHub URL" />
          <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Branch or tag (optional, default branch)" aria-label="Branch" />
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" disabled={!gh.trim()} loading={busy === 'github'}>Import repository</Button>
            <Link to="/settings" className="text-xs text-fg-3 hover:text-accent-2">Private repo? Add a token</Link>
          </div>
        </form>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <h2 className="text-[15px] font-semibold text-fg-2">Indexed repositories ({repos.length})</h2>
        <div className="flex flex-wrap gap-2 items-center">
          <Segmented value={source} onChange={setSource} options={[{ value: 'all', label: 'All' }, { value: 'github', label: 'GitHub' }, { value: 'local', label: 'Local' }, { value: 'sample', label: 'Sample' }]} />
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
            <input className="input pl-8 w-64" placeholder="Search name, path or language…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search repositories" />
          </div>
        </div>
      </div>

      {repos.length === 0 ? (
        <Card><Empty icon={FolderOpen} title="No repositories yet">Index the sample, a local folder or a GitHub repository to get started.</Empty></Card>
      ) : filtered.length === 0 ? (
        <Card><Empty icon={Search} title="No matches">No repository matches “{query}”.</Empty></Card>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-2 gap-4">
          {filtered.map((r) => (
            <RepoCard
              key={r.id}
              repo={r}
              active={r.id === activeRepoId}
              job={jobFor(r.id)}
              onActivate={(to) => { selectRepo(r.id); navigate(to); }}
              onReindex={async () => {
                try {
                  const { job } = await api.reindex(r.id);
                  watchJob(job.id);
                  await refreshRepos();
                } catch (e) {
                  toast(e.message, 'error');
                }
              }}
              onDelete={() => setConfirm(r)}
            />
          ))}
        </div>
      )}

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Remove repository"
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant="danger"
              icon={Trash2}
              loading={busy === 'delete'}
              onClick={async () => {
                setBusy('delete');
                try {
                  await api.removeRepo(confirm.id);
                  toast(`Removed ${confirm.name}`, 'success');
                  await refreshRepos();
                  setConfirm(null);
                } catch (e) {
                  toast(e.message, 'error');
                } finally {
                  setBusy(null);
                }
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-2">Remove <strong className="text-fg">{confirm?.name}</strong> from Code0 Explorer? Its index, chats and history will be deleted. {confirm?.source === 'github' ? 'The downloaded copy is deleted too.' : 'Your files on disk are not touched.'}</p>
      </Modal>
    </div>
  );
}
