import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Timer, FileCode2, MessageSquareText, Gauge, Languages, ShieldCheck, History } from 'lucide-react';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend } from 'recharts';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { num, ms, pct, timeAgo, langColor } from '../lib/format.js';
import { Button, Card, CardHeader, Stat, PageHeader, Spinner, Segmented, TrustBadge, Badge } from '../components/ui.jsx';

const tooltipStyle = { background: '#1b202b', border: '1px solid #323a4c', borderRadius: 8, fontSize: 12 };
const TRUST_COLORS = { high: '#34c77b', medium: '#f0b24a', low: '#f2667a', abstained: '#8b93a7', 'n/a': '#5b6478' };

export default function Metrics() {
  const { activeRepo, toast } = useApp();
  const [scope, setScope] = useState('all');
  const [m, setM] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = () => {
    setLoading(true);
    api.metrics(scope === 'repo' ? activeRepo?.id : undefined).then(setM).catch((e) => toast(e.message, 'error')).finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [scope, activeRepo?.id]);

  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <PageHeader
        title="Metrics"
        subtitle="Indexing performance, file analysis, query history, AI response times and repository complexity, computed from real usage."
        actions={<>
          <Segmented value={scope} onChange={setScope} options={[{ value: 'all', label: 'All repositories' }, ...(activeRepo ? [{ value: 'repo', label: activeRepo.name }] : [])]} />
          <Button size="sm" icon={RefreshCw} loading={loading} onClick={load}>Refresh</Button>
        </>}
      />
      {!m ? <Spinner label="Loading metrics…" /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Stat label="Index runs" value={num(m.indexing.runs)} icon={History} sub={`${m.indexing.failed} failed`} />
            <Stat label="Avg indexing time" value={ms(m.indexing.avgDurationMs)} icon={Timer} sub={`parse ${ms(m.indexing.avgIndexMs)}`} />
            <Stat label="Files analyzed" value={num(m.files.total)} icon={FileCode2} sub={`${num(m.files.lines)} lines · ${num(m.files.tests)} tests`} />
            <Stat label="Queries" value={num(m.queries.total)} icon={MessageSquareText} sub={Object.entries(m.queries.engines).map(([k, v]) => `${v} ${k}`).join(' · ') || 'none yet'} />
            <Stat label="Avg AI response" value={ms(m.queries.avgAiLatencyMs)} icon={Gauge} sub={`all engines ${ms(m.queries.avgLatencyMs)}`} />
            <Stat label="Avg evidence coverage" value={pct(m.queries.avgCoverage)} icon={ShieldCheck} tone={m.queries.avgCoverage >= 0.8 ? 'ok' : m.queries.avgCoverage ? 'warn' : undefined} sub="verified statements" />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader title="Language distribution" subtitle="Files and lines per language" icon={Languages} />
              <div className="h-64 px-3 pb-3">
                <ResponsiveContainer>
                  <BarChart data={m.files.byLanguage.slice(0, 10)}>
                    <XAxis dataKey="language" stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} width={40} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#1b202b' }} />
                    <Bar dataKey="files" radius={[4, 4, 0, 0]}>{m.files.byLanguage.slice(0, 10).map((l) => <Cell key={l.language} fill={langColor(l.language)} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <CardHeader title="Indexing time" subtitle="Duration of recent index runs" icon={Timer} />
              <div className="h-64 px-3 pb-3">
                {m.indexing.series.length === 0 ? <p className="text-sm text-fg-3 px-2">No runs yet.</p> : (
                  <ResponsiveContainer>
                    <BarChart data={m.indexing.series.map((s, i) => ({ ...s, label: `${s.repo.slice(0, 12)} #${i + 1}` }))}>
                      <XAxis dataKey="label" stroke="#5b6478" fontSize={10} tickLine={false} axisLine={false} />
                      <YAxis stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} width={48} unit=" ms" />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#1b202b' }} formatter={(v, k) => (k === 'durationMs' ? ms(v) : v)} />
                      <Bar dataKey="durationMs" fill="#7c5cff" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader title="Response time per query" subtitle="Last 40 answers" icon={Gauge} />
              <div className="h-60 px-3 pb-3">
                {m.queries.latencySeries.length === 0 ? <p className="text-sm text-fg-3 px-2">No queries yet.</p> : (
                  <ResponsiveContainer>
                    <LineChart data={m.queries.latencySeries}>
                      <XAxis dataKey="i" stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis stroke="#5b6478" fontSize={11} tickLine={false} axisLine={false} width={48} unit=" ms" />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => ms(v)} />
                      <Line type="monotone" dataKey="latencyMs" stroke="#9b84ff" strokeWidth={2} dot={{ r: 2 }} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>
            <Card>
              <CardHeader title="Answer confidence" subtitle="From automatic verification" icon={ShieldCheck} />
              <div className="h-60 px-3 pb-3">
                {Object.keys(m.queries.trust).length === 0 ? <p className="text-sm text-fg-3 px-2">No answers yet.</p> : (
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={Object.entries(m.queries.trust).map(([name, value]) => ({ name, value }))} dataKey="value" innerRadius={45} outerRadius={75} paddingAngle={2} stroke="none">
                        {Object.keys(m.queries.trust).map((k) => <Cell key={k} fill={TRUST_COLORS[k] || '#7c5cff'} />)}
                      </Pie>
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Tooltip contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Repository complexity indicators" icon={Gauge} />
            <div className="overflow-x-auto pb-2">
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-xs text-fg-3"><th className="px-5 py-2 font-medium">Repository</th><th className="font-medium">Files</th><th className="font-medium">Lines of code</th><th className="font-medium">Functions</th><th className="font-medium">Avg complexity</th><th className="font-medium">Max complexity</th><th className="font-medium pr-5">Findings</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {m.complexity.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-2.5"><Link className="hover:text-accent-2 font-medium" to={`/repositories/${r.id}`}>{r.repo}</Link></td>
                      <td>{num(r.files)}</td><td>{num(r.codeLines)}</td><td>{num(r.functions)}</td>
                      <td><div className="flex items-center gap-2"><div className="w-20 h-1.5 rounded-full bg-ink-2 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.avg * 10)}%`, background: r.avg > 8 ? '#f2667a' : r.avg > 4 ? '#f0b24a' : '#34c77b' }} /></div>{r.avg}</div></td>
                      <td><Badge tone={r.max > 20 ? 'bad' : r.max > 10 ? 'warn' : 'neutral'}>{r.max}</Badge></td>
                      <td className="pr-5">{num(r.issues)}</td>
                    </tr>
                  ))}
                  {m.complexity.length === 0 && <tr><td className="px-5 py-3 text-fg-3">No indexed repositories.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader title="Query history" subtitle="Most recent answers" icon={MessageSquareText} />
            <div className="overflow-x-auto pb-2">
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-xs text-fg-3"><th className="px-5 py-2 font-medium">Answer</th><th className="font-medium">Repository</th><th className="font-medium">Type</th><th className="font-medium">Engine</th><th className="font-medium">Response</th><th className="font-medium">Confidence</th><th className="font-medium pr-5">When</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {m.queries.history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-5 py-2.5 max-w-xs"><Link to={`/ask/${h.conversationId}`} className="truncate block hover:text-accent-2">{h.preview.replace(/[`*#_>]/g, '')}</Link></td>
                      <td className="text-fg-2">{h.repo}</td><td className="text-fg-3">{h.intent}</td>
                      <td><Badge tone={h.engine === 'ai' ? 'accent' : 'neutral'}>{h.engine === 'ai' ? h.model : 'index'}</Badge></td>
                      <td>{ms(h.latencyMs)}</td>
                      <td>{h.trust && <TrustBadge level={h.trust} coverage={h.coverage} />}</td>
                      <td className="pr-5 text-fg-3 text-xs">{timeAgo(h.at)}</td>
                    </tr>
                  ))}
                  {m.queries.history.length === 0 && <tr><td className="px-5 py-3 text-fg-3">No queries yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
