import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderGit2, FileCode2, Languages, MessageSquareText, ShieldCheck, AlertTriangle, Activity, Sparkles, ArrowRight, Package, Timer } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { num, ms, timeAgo, langColor } from '../lib/format.js';
import { Card, CardHeader, Stat, PageHeader, Button, Skeleton, StatusBadge, Empty, Badge, Github } from '../components/ui.jsx';

const tooltipStyle = { background: '#1b202b', border: '1px solid #323a4c', borderRadius: 8, fontSize: 12 };
const ACT_ICON = { repo_indexed: FolderGit2, repo_reindexed: FolderGit2, query: MessageSquareText, verify: ShieldCheck, probe: ShieldCheck, repo_failed: AlertTriangle, export: FileCode2 };

export default function Dashboard() {
  const { user, repos, selectRepo, watchJob, toast } = useApp();
  const [d, setD] = useState(null);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api.dashboard().then(setD).catch((e) => toast(e.message, 'error'));
  }, [repos.length, toast]);

  const indexSample = async () => {
    setAdding(true);
    try {
      const r = await api.addSample();
      selectRepo(r.repo.id);
      watchJob(r.job.id, { onDone: () => api.dashboard().then(setD) });
      navigate('/repositories');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setAdding(false);
    }
  };

  const langs = d ? Object.entries(d.languages).sort((a, b) => b[1] - a[1]) : [];
  const t = d?.totals;

  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <PageHeader
        title={`Welcome${user?.name ? `, ${user.name.split(' ')[0]}` : ''}`}
        subtitle="An overview of everything Code0 Explorer has indexed and answered for you."
        actions={
          <>
            <Link to="/repositories"><Button icon={FolderGit2}>Add repository</Button></Link>
            <Link to="/ask"><Button variant="primary" icon={MessageSquareText}>Ask the code</Button></Link>
          </>
        }
      />

      {!d ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[...Array(8)].map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : t.repositories === 0 ? (
        <Card className="mb-6">
          <Empty icon={Sparkles} title="Index your first repository" action={<div className="flex flex-wrap gap-2 justify-center"><Button variant="primary" onClick={indexSample} loading={adding} icon={Package}>Try the sample repo</Button><Link to="/repositories"><Button icon={Github}>Import from GitHub</Button></Link></div>}>
            Code0 Explorer scans the files, extracts functions, imports, routes and dependencies, and makes the codebase explorable and answerable.
          </Empty>
        </Card>
      ) : null}

      {t && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            <Stat label="Repositories indexed" value={num(t.repositories)} icon={FolderGit2} sub={`${num(t.symbols)} symbols extracted`} />
            <Stat label="Files analyzed" value={num(t.files)} icon={FileCode2} sub={`${num(t.linesOfCode)} lines of code`} />
            <Stat label="Languages detected" value={num(t.languages)} icon={Languages} sub={langs.slice(0, 3).map(([l]) => l).join(', ') || '—'} />
            <Stat label="AI queries" value={num(t.queries)} icon={MessageSquareText} sub={`${num(t.aiQueries)} via AI provider · avg ${ms(t.avgResponseMs)}`} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
            <Stat label="Verifications run" value={num(t.verifications)} icon={ShieldCheck} sub="Trust Probe checks" />
            <Stat label="Static-analysis findings" value={num(t.issues)} icon={AlertTriangle} tone={t.issues ? 'warn' : undefined} sub="across all repositories" />
            <Stat label="High-confidence answers" value={num(d.trustLevels.high || 0)} icon={ShieldCheck} tone="ok" sub={`of ${num(t.queries)} answers`} />
            <Stat label="AI provider" value={d.aiConfigured ? 'Connected' : 'Index only'} tone={d.aiConfigured ? 'ok' : undefined} icon={Timer} sub={d.aiConfigured ? 'Answers use your AI model' : <Link className="text-accent-2 hover:underline" to="/settings">Add an API key</Link>} />
          </div>

          <div className="grid lg:grid-cols-3 gap-4 mb-4">
            <Card className="lg:col-span-2">
              <CardHeader title="Questions asked" subtitle="Last 14 days" icon={Activity} />
              <div className="h-56 px-2 pb-3">
                <ResponsiveContainer>
                  <AreaChart data={d.queriesByDay}>
                    <defs>
                      <linearGradient id="q" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#7c5cff" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#7c5cff" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="day" stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} width={28} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: '#323a4c' }} />
                    <Area type="monotone" dataKey="queries" stroke="#9b84ff" strokeWidth={2} fill="url(#q)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <CardHeader title="Languages" subtitle="Files per language" icon={Languages} />
              {langs.length ? (
                <div className="flex items-center gap-2 px-4 pb-4">
                  <div className="w-36 h-36 shrink-0">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={langs.map(([name, value]) => ({ name, value }))} dataKey="value" innerRadius={38} outerRadius={64} paddingAngle={2} stroke="none">
                          {langs.map(([l]) => <Cell key={l} fill={langColor(l)} />)}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="space-y-1 text-[13px] min-w-0 flex-1">
                    {langs.slice(0, 7).map(([l, n]) => (
                      <li key={l} className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: langColor(l) }} />
                        <span className="truncate flex-1">{l}</span>
                        <span className="text-fg-3">{n}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : <p className="px-5 pb-5 text-sm text-fg-3">No files yet.</p>}
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader title="Codebase analysis overview" subtitle="Your most recently indexed repositories" icon={FolderGit2} actions={<Link to="/repositories" className="text-xs text-accent-2 hover:underline">View all</Link>} />
              <div className="divide-y divide-line">
                {d.repos.length === 0 && <p className="px-5 pb-5 text-sm text-fg-3">Nothing indexed yet.</p>}
                {d.repos.map((r) => (
                  <Link key={r.id} to={`/repositories/${r.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-panel-2/60 transition">
                    <div className="w-9 h-9 rounded-lg bg-panel-2 border border-line grid place-items-center text-fg-2">{r.source === 'github' ? <Github size={16} /> : <FolderGit2 size={16} />}</div>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{r.name}</div>
                      <div className="text-xs text-fg-3 truncate">{r.github?.fullName || r.source} · {r.indexedAt ? `indexed ${timeAgo(r.indexedAt)}` : 'not indexed yet'}</div>
                    </div>
                    {r.stats && (
                      <div className="hidden md:flex gap-5 text-center text-xs text-fg-3">
                        <div><div className="text-fg font-semibold text-sm">{num(r.stats.files)}</div>files</div>
                        <div><div className="text-fg font-semibold text-sm">{num(r.stats.symbols)}</div>symbols</div>
                        <div><div className="text-fg font-semibold text-sm">{r.stats.avgComplexity}</div>avg cx</div>
                        <div><div className={`font-semibold text-sm ${r.stats.issues ? 'text-warn' : 'text-fg'}`}>{num(r.stats.issues || 0)}</div>issues</div>
                      </div>
                    )}
                    <StatusBadge status={r.status} />
                    <ArrowRight size={15} className="text-fg-3" />
                  </Link>
                ))}
              </div>
            </Card>
            <Card>
              <CardHeader title="Recent activity" icon={Activity} />
              <ul className="px-5 pb-4 space-y-3">
                {d.activities.length === 0 && <li className="text-sm text-fg-3">No activity yet.</li>}
                {d.activities.slice(0, 9).map((a) => {
                  const Icon = ACT_ICON[a.type] || Activity;
                  return (
                    <li key={a.id} className="flex gap-2.5">
                      <span className={`w-7 h-7 shrink-0 rounded-lg grid place-items-center ${a.type === 'repo_failed' ? 'bg-bad/10 text-bad' : 'bg-panel-2 text-fg-2'}`}><Icon size={14} /></span>
                      <div className="min-w-0">
                        <div className="text-[13px] leading-snug line-clamp-2">{a.message}</div>
                        <div className="text-[11px] text-fg-3">{timeAgo(a.createdAt)}{a.meta?.trust ? <> · <Badge className="!py-0">{a.meta.trust}</Badge></> : null}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
