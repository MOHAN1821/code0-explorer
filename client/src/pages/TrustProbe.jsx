import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, FileSearch, MessageSquareText, FlaskConical, Play, CheckCircle2, XCircle, History, FolderGit2, ClipboardPaste } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { pct, timeAgo } from '../lib/format.js';
import { Button, Card, CardHeader, Tabs, Empty, Spinner, TrustBadge, Badge, Stat, Select, Segmented, cx } from '../components/ui.jsx';
import TrustReport from '../components/TrustReport.jsx';
import SourcePanel from '../components/SourcePanel.jsx';
import Markdown from '../components/Markdown.jsx';

const EXAMPLE = `The checkout flow starts in \`createOrderHandler\` (src/routes/orders.js), which calls \`createOrder\`.
\`createOrder\` calls \`calculateTotal\` and then \`reserveStock\` before saving the order.
Orders are persisted to PostgreSQL through the \`OrderModel\` class.
If stock is missing, \`createOrder\` calls \`refundPayment\`.
The JWT is validated by \`verifyToken\`.`;

function VerifyTab({ repo, onCite }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const [history, setHistory] = useState([]);
  const loadHistory = () => api.verifications(repo.id).then((r) => setHistory(r.verifications)).catch(() => {});
  useEffect(() => {
    setOut(null);
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo.id]);
  const run = async () => {
    setBusy(true);
    try {
      setOut(await api.verify(repo.id, text));
      loadHistory();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="font-semibold">Verify an explanation against the code</h3>
            <p className="text-sm text-fg-3 mt-0.5">Paste any explanation: from Code0, ChatGPT, a teammate or documentation. Each statement is checked against <strong className="text-fg-2">{repo.name}</strong>: identifiers must exist, call relationships must be in the call graph, and technologies must appear in the dependencies.</p>
          </div>
          {repo.source === 'sample' && <Button size="sm" icon={ClipboardPaste} onClick={() => setText(EXAMPLE)}>Load example</Button>}
        </div>
        <textarea className="input font-mono text-[12.5px] min-h-[150px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste an explanation of this codebase…" aria-label="Explanation to verify" />
        <div className="flex justify-end mt-3"><Button variant="primary" icon={ShieldCheck} loading={busy} disabled={text.trim().length < 10} onClick={run}>Verify against index</Button></div>
      </Card>
      {out && (
        <Card className="p-5">
          <TrustReport trust={out.result} onOpenRef={onCite} />
        </Card>
      )}
      {history.length > 0 && (
        <Card>
          <CardHeader title="Verification history" icon={History} />
          <ul className="divide-y divide-line">
            {history.map((v) => (
              <li key={v.id}>
                <button className="w-full flex items-center gap-3 px-5 py-2.5 text-left hover:bg-panel-2/60" onClick={async () => { setText(v.text); setOut(await api.verification(v.id)); }}>
                  <TrustBadge level={v.level} coverage={v.coverage} />
                  <span className="text-[13px] truncate flex-1">{v.label}</span>
                  <span className="text-xs text-fg-3">{v.counts.unsupported} unsupported · {timeAgo(v.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function AnswersTab({ repo, onCite }) {
  const [answers, setAnswers] = useState(null);
  const [sel, setSel] = useState(null);
  const [level, setLevel] = useState('all');
  useEffect(() => {
    api.trustAnswers(repo.id).then((r) => { setAnswers(r.answers); setSel(r.answers[0] || null); }).catch(() => setAnswers([]));
  }, [repo.id]);
  if (!answers) return <Spinner label="Loading answers…" />;
  if (!answers.length) return <Card><Empty icon={MessageSquareText} title="No answers yet" action={<Link to="/ask"><Button variant="primary">Ask the code</Button></Link>}>Every answer from Ask the Code is automatically verified. Its evidence appears here.</Empty></Card>;
  const shown = level === 'all' ? answers : answers.filter((a) => a.trust?.level === level);
  return (
    <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-4">
      <Card className="overflow-hidden">
        <div className="p-3 border-b border-line"><Segmented value={level} onChange={setLevel} options={[{ value: 'all', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Partial' }, { value: 'low', label: 'Low' }]} /></div>
        <ul className="divide-y divide-line max-h-[640px] overflow-auto">
          {shown.map((a) => (
            <li key={a.id}>
              <button className={cx('w-full text-left px-4 py-3 hover:bg-panel-2/60', sel?.id === a.id && 'bg-accent/10')} onClick={() => setSel(a)}>
                <div className="text-[13px] font-medium truncate">{a.question || '(question)'}</div>
                <div className="flex items-center gap-2 mt-1"><TrustBadge level={a.trust.level} coverage={a.trust.coverage} /><span className="text-[11px] text-fg-3">{a.engine === 'ai' ? a.model : 'index'} · {timeAgo(a.createdAt)}</span></div>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      {sel && (
        <Card className="p-5 space-y-4 min-w-0">
          <div>
            <div className="text-xs text-fg-3">Question</div>
            <div className="font-medium">{sel.question}</div>
          </div>
          <div className="card bg-ink-2 p-4 max-h-72 overflow-auto"><Markdown content={sel.content} sources={sel.sources} onCite={onCite} /></div>
          <TrustReport trust={sel.trust} onOpenRef={onCite} />
          <div>
            <div className="text-xs font-medium text-fg-2 mb-1.5">Source references ({sel.sources.length})</div>
            <div className="flex flex-wrap gap-1.5">{sel.sources.map((s) => <button key={s.n} className={cx('chip', s.used === false && 'opacity-50')} onClick={() => onCite(s)}>[{s.n}] {s.file}:{s.startLine}–{s.endLine}</button>)}</div>
            {sel.sources.length === 0 && <p className="text-xs text-warn">This answer has no source references.</p>}
          </div>
        </Card>
      )}
    </div>
  );
}

function ProbeTab({ repo }) {
  const { toast } = useApp();
  const [engine, setEngine] = useState('index');
  const [count, setCount] = useState('6');
  const [busy, setBusy] = useState(false);
  const [probes, setProbes] = useState([]);
  const [cur, setCur] = useState(null);
  const [ai, setAi] = useState(null);
  useEffect(() => {
    api.probes(repo.id).then((r) => { setProbes(r.probes); setCur(r.probes[0] || null); }).catch(() => {});
    api.settings().then((s) => setAi(s.effectiveAi)).catch(() => {});
  }, [repo.id]);
  const run = async () => {
    setBusy(true);
    try {
      const { probe } = await api.probe(repo.id, Number(count), engine);
      setCur(probe);
      setProbes((p) => [probe, ...p]);
      toast(`Probe finished: ${pct(probe.notFoundPrecision)} of fake symbols refused`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h3 className="font-semibold">Hallucination probe</h3>
        <p className="text-sm text-fg-3 mt-0.5 mb-4">Asks about functions that <strong className="text-fg-2">do not exist</strong> (they must be refused) and functions that <strong className="text-fg-2">do exist</strong> (they must be answered). Results are measured from real answers, nothing is simulated.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label">Engine</label><Segmented value={engine} onChange={setEngine} options={[{ value: 'index', label: 'Index engine' }, { value: 'ai', label: ai ? `AI: ${ai.model}` : 'AI (not configured)' }]} /></div>
          <div><label className="label" htmlFor="count">Questions per group</label><Select id="count" value={count} onChange={setCount} options={(engine === 'ai' ? ['3', '5', '8'] : ['4', '6', '10', '20']).map((v) => ({ value: v, label: v }))} /></div>
          <Button variant="primary" icon={Play} loading={busy} disabled={engine === 'ai' && !ai} onClick={run}>Run probe</Button>
          {engine === 'ai' && !ai && <Link to="/settings" className="text-xs text-accent-2 hover:underline">Configure an AI provider</Link>}
        </div>
      </Card>
      {cur && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Not-found precision" value={pct(cur.notFoundPrecision)} tone={cur.notFoundPrecision >= 0.95 ? 'ok' : 'bad'} sub="fake symbols correctly refused · target ≥ 95%" />
            <Stat label="Real-symbol answer rate" value={pct(cur.realAnswerRate)} tone={cur.realAnswerRate >= 0.95 ? 'ok' : 'warn'} sub="existing symbols answered" />
            <Stat label="Engine" value={cur.engine === 'ai' ? 'AI' : 'Index'} sub={cur.model} />
            <Stat label="Questions" value={cur.results.length} sub={timeAgo(cur.createdAt)} />
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-xs text-fg-3"><th className="px-5 py-2.5 font-medium">Asked about</th><th className="font-medium">Exists?</th><th className="font-medium">Response</th><th className="font-medium">Answer excerpt</th><th className="font-medium pr-5">Result</th></tr></thead>
              <tbody className="divide-y divide-line">
                {cur.results.map((r) => (
                  <tr key={`${r.name}${r.expectExists}`}>
                    <td className="px-5 py-2.5"><code className="code-inline">{r.name}</code></td>
                    <td>{r.expectExists ? 'Yes' : <span className="text-fg-3">No (fake)</span>}</td>
                    <td>{r.error ? <Badge tone="bad">error</Badge> : r.refused ? <Badge>Refused</Badge> : <Badge tone="accent">Answered</Badge>}</td>
                    <td className="text-fg-3 text-xs max-w-md truncate" title={r.error || r.excerpt}>{r.error || r.excerpt}</td>
                    <td className="pr-5">{r.passed ? <span className="text-ok inline-flex items-center gap-1"><CheckCircle2 size={14} /> Pass</span> : <span className="text-bad inline-flex items-center gap-1"><XCircle size={14} /> Fail</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
      {probes.length > 1 && (
        <Card>
          <CardHeader title="Previous probes" icon={History} />
          <ul className="divide-y divide-line">
            {probes.map((p) => (
              <li key={p.id}><button className={cx('w-full flex items-center gap-3 px-5 py-2.5 text-left hover:bg-panel-2/60 text-[13px]', cur?.id === p.id && 'bg-accent/10')} onClick={() => setCur(p)}>
                <Badge>{p.engine}</Badge><span className="flex-1">{new Date(p.createdAt).toLocaleString()}</span><span>Not-found {pct(p.notFoundPrecision)}</span><span className="text-fg-3">Real {pct(p.realAnswerRate)}</span>
              </button></li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export default function TrustProbe() {
  const { activeRepo } = useApp();
  const [tab, setTab] = useState('verify');
  const [cite, setCite] = useState(null);
  if (!activeRepo) return <div className="p-8"><Empty icon={FolderGit2} title="No repository selected" action={<Link to="/repositories"><Button variant="primary">Add a repository</Button></Link>} /></div>;
  if (!activeRepo.indexedAt) return <div className="p-8"><Empty icon={FolderGit2} title={`${activeRepo.name} is still indexing`} /></div>;
  return (
    <div className="h-full grid xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="p-6 lg:p-8 overflow-auto min-w-0">
        <div className="mb-5">
          <h1 className="text-2xl font-bold tracking-tight">Trust Probe</h1>
          <p className="text-fg-3 mt-1 max-w-3xl">Verify AI explanations against the indexed code of <strong className="text-fg-2">{activeRepo.name}</strong>. Evidence comes only from the index: cited sources, identifiers that exist, call relationships in the call graph, and declared dependencies.</p>
        </div>
        <Tabs className="mb-5" value={tab} onChange={setTab} tabs={[{ id: 'verify', label: 'Verify an explanation', icon: FileSearch }, { id: 'answers', label: 'AI answer evidence', icon: MessageSquareText }, { id: 'probe', label: 'Hallucination probe', icon: FlaskConical }]} />
        {tab === 'verify' && <VerifyTab repo={activeRepo} onCite={setCite} />}
        {tab === 'answers' && <AnswersTab repo={activeRepo} onCite={setCite} />}
        {tab === 'probe' && <ProbeTab repo={activeRepo} />}
      </div>
      <aside className="hidden xl:flex flex-col border-l border-line bg-ink-2 min-h-0">
        <SourcePanel repoId={activeRepo.id} citation={cite} onClose={() => setCite(null)} emptyHint="Click a verified identifier (✓) or a source reference to open the code that backs it." />
      </aside>
    </div>
  );
}
