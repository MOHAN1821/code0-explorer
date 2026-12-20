import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, Plus, Send, Trash2, MessageSquareText, Search, Sparkles, Database, ShieldCheck, ChevronDown, ChevronRight, Pencil, Copy, FolderGit2, Bot, AlertTriangle, PanelRightClose } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { ms, timeAgo } from '../lib/format.js';
import { Button, Empty, IconButton, Spinner, TrustBadge, Segmented, cx } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';
import SourcePanel from '../components/SourcePanel.jsx';
import TrustReport from '../components/TrustReport.jsx';

const PROMPTS = [
  'Explain this project architecture',
  'Where is the application entry point?',
  'How does authentication work?',
  'Find API endpoints',
  'Trace the execution flow of the main request',
  'Identify dependencies',
  'Explain relationships between modules',
  'Find bugs or suspicious code',
  'Generate onboarding documentation',
];

function AssistantMessage({ m, onCite, activeCite, toast }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const used = m.sources.filter((s) => s.used !== false);
  return (
    <div className="flex gap-3">
      <div className={cx('w-8 h-8 shrink-0 rounded-lg grid place-items-center', m.engine === 'ai' ? 'bg-accent/20 text-accent-2' : 'bg-panel-2 text-fg-2')}>{m.engine === 'ai' ? <Bot size={16} /> : <Database size={15} />}</div>
      <div className="min-w-0 flex-1">
        <div className="card px-4 py-3.5 rounded-tl-sm">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <TrustBadge level={m.trust.level} coverage={m.trust.coverage} />
            <span className="text-[11.5px] text-fg-3">{m.engine === 'ai' ? m.model : 'Code0 index engine'} · {used.length} source{used.length === 1 ? '' : 's'} · {ms(m.latencyMs)}</span>
          </div>
          {m.aiError && (
            <div className="mb-2 text-[12.5px] rounded-lg border border-warn/30 bg-warn/10 text-[#f6dcae] px-3 py-1.5 flex gap-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              AI provider failed ({m.aiError}). This answer came from the index engine instead.
            </div>
          )}
          <Markdown content={m.content} sources={m.sources} onCite={onCite} activeN={activeCite?.answerId === m.id ? activeCite.n : null} />
          <div className="flex flex-wrap items-center gap-3 mt-3 pt-2.5 border-t border-line">
            <button className="text-xs text-fg-2 hover:text-fg inline-flex items-center gap-1" onClick={() => setShowEvidence((s) => !s)}>
              {showEvidence ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <ShieldCheck size={13} /> Evidence check ({m.trust.counts.supported}/{m.trust.counts.sentences} supported)
            </button>
            {m.trust.warnings.length > 0 && !showEvidence && <span className="text-xs text-warn">{m.trust.warnings.length} warning{m.trust.warnings.length > 1 ? 's' : ''}</span>}
            <button className="text-xs text-fg-3 hover:text-fg inline-flex items-center gap-1 ml-auto" onClick={() => { navigator.clipboard?.writeText(m.content); toast('Answer copied', 'success'); }}><Copy size={12} /> Copy</button>
          </div>
          {showEvidence && (
            <div className="mt-3">
              <TrustReport trust={m.trust} onOpenRef={(ref) => onCite({ ...ref, n: null })} />
              {used.length > 0 && (
                <div className="mt-3">
                  <div className="text-xs font-medium text-fg-2 mb-1.5">Sources sent to the model / cited</div>
                  <div className="flex flex-wrap gap-1.5">
                    {m.sources.map((s) => (
                      <button key={s.n} className={cx('chip', s.used === false && 'opacity-50')} onClick={() => onCite(s)} title={s.used === false ? 'Provided as context but not cited' : 'Cited'}>
                        [{s.n}] {s.file}:{s.startLine}–{s.endLine}{s.label ? ` · ${s.label}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Chat() {
  const { conversationId } = useParams();
  const { activeRepo, repos, toast } = useApp();
  const navigate = useNavigate();
  const [convs, setConvs] = useState([]);
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState('');
  const [cite, setCite] = useState(null);
  const [engine, setEngine] = useState('auto');
  const [aiInfo, setAiInfo] = useState(null);
  const [showSources, setShowSources] = useState(true);
  const end = useRef(null);
  const inputRef = useRef(null);

  const repo = conv ? repos.find((r) => r.id === conv.repoId) || activeRepo : activeRepo;

  const loadConvs = useCallback(() => {
    if (!activeRepo) return;
    api.conversations({ repoId: activeRepo.id }).then((r) => setConvs(r.conversations)).catch(() => {});
  }, [activeRepo]);

  useEffect(() => {
    loadConvs();
    api.settings().then((s) => setAiInfo(s.effectiveAi)).catch(() => {});
  }, [loadConvs]);

  useEffect(() => {
    setCite(null);
    if (!conversationId) {
      setConv(null);
      setMessages([]);
      return;
    }
    setLoading(true);
    api
      .conversation(conversationId)
      .then((r) => {
        setConv(r.conversation);
        setMessages(r.messages);
      })
      .catch((e) => {
        toast(e.message, 'error');
        navigate('/ask');
      })
      .finally(() => setLoading(false));
  }, [conversationId, navigate, toast]);

  // switching repository starts a fresh view
  const lastRepo = useRef(activeRepo?.id);
  useEffect(() => {
    if (lastRepo.current && activeRepo?.id !== lastRepo.current && conv && conv.repoId !== activeRepo?.id) navigate('/ask');
    lastRepo.current = activeRepo?.id;
  }, [activeRepo?.id, conv, navigate]);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const send = async (text) => {
    const content = (text ?? input).trim();
    if (!content || sending || !repo) return;
    setSending(true);
    setInput('');
    const temp = { id: `tmp-${Date.now()}`, role: 'user', content, createdAt: new Date().toISOString() };
    setMessages((m) => [...m, temp]);
    try {
      let c = conv;
      if (!c) {
        c = (await api.createConversation(repo.id)).conversation;
        setConv(c);
        navigate(`/ask/${c.id}`, { replace: true });
      }
      const r = await api.send(c.id, content, engine === 'index' ? 'index' : undefined);
      setMessages((m) => [...m.filter((x) => x.id !== temp.id), r.userMessage, r.message]);
      setConv(r.conversation);
      const first = r.message.sources.find((s) => s.used !== false);
      if (first && window.innerWidth > 1280) setCite({ ...first, answerId: r.message.id });
      loadConvs();
    } catch (e) {
      toast(e.message, 'error');
      setMessages((m) => m.filter((x) => x.id !== temp.id));
      setInput(content);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  if (!activeRepo && !conv) {
    return (
      <div className="p-8">
        <Empty icon={FolderGit2} title="No repository selected" action={<Link to="/repositories"><Button variant="primary">Add a repository</Button></Link>}>
          Index a repository first, then ask questions about its code.
        </Empty>
      </div>
    );
  }
  if (repo && !repo.indexedAt) {
    return <div className="p-8"><Empty icon={Loader2} title={`${repo.name} is still indexing`}>Answers become available as soon as indexing finishes.</Empty></div>;
  }

  const shownConvs = convs.filter((c) => !filter || c.title.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className={cx('h-full grid', showSources ? 'xl:grid-cols-[260px_minmax(0,1fr)_minmax(380px,34%)] lg:grid-cols-[240px_minmax(0,1fr)]' : 'lg:grid-cols-[240px_minmax(0,1fr)]')}>
      {/* conversations */}
      <aside className="hidden lg:flex flex-col border-r border-line bg-ink-2 min-h-0">
        <div className="p-3 space-y-2 border-b border-line">
          <Button variant="primary" className="w-full" icon={Plus} onClick={() => navigate('/ask')}>New chat</Button>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
            <input className="input pl-7 py-1.5 text-[13px]" placeholder="Search chats…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search chats" />
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2 space-y-0.5">
          {shownConvs.length === 0 && <p className="text-xs text-fg-3 p-2">No chats yet for {activeRepo?.name}.</p>}
          {shownConvs.map((c) => (
            <div key={c.id} className={cx('group flex items-center gap-1 rounded-lg px-2.5 py-2 cursor-pointer', c.id === conv?.id ? 'bg-accent/15 text-white' : 'text-fg-2 hover:bg-panel')} onClick={() => navigate(`/ask/${c.id}`)}>
              <MessageSquareText size={14} className="shrink-0 opacity-70" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] truncate">{c.title}</div>
                <div className="text-[10.5px] text-fg-3">{timeAgo(c.updatedAt)} · {c.messageCount || 0} msgs</div>
              </div>
              <button
                className="opacity-0 group-hover:opacity-100 text-fg-3 hover:text-fg p-1"
                aria-label="Rename chat"
                onClick={async (e) => {
                  e.stopPropagation();
                  const t = window.prompt('Rename chat', c.title);
                  if (t?.trim()) {
                    await api.renameConversation(c.id, t.trim()).catch((er) => toast(er.message, 'error'));
                    loadConvs();
                    if (c.id === conv?.id) setConv({ ...conv, title: t.trim() });
                  }
                }}
              >
                <Pencil size={12} />
              </button>
              <button
                className="opacity-0 group-hover:opacity-100 text-fg-3 hover:text-bad p-1"
                aria-label="Delete chat"
                onClick={async (e) => {
                  e.stopPropagation();
                  if (!window.confirm(`Delete “${c.title}”?`)) return;
                  await api.deleteConversation(c.id).catch((er) => toast(er.message, 'error'));
                  loadConvs();
                  if (c.id === conv?.id) navigate('/ask');
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* thread */}
      <section className="flex flex-col min-h-0 min-w-0">
        <div className="flex items-center gap-3 px-5 py-2.5 border-b border-line min-h-[52px]">
          <div className="min-w-0 flex-1">
            <div className="font-semibold truncate">{conv?.title || 'New chat'}</div>
            <div className="text-xs text-fg-3 truncate">{repo?.name} · {repo?.stats?.symbols} symbols · {aiInfo && engine !== 'index' ? <>AI: {aiInfo.model}</> : <>Index engine{!aiInfo && <> · <Link to="/settings" className="text-accent-2 hover:underline">add an AI key</Link></>}</>}</div>
          </div>
          <Segmented value={engine} onChange={setEngine} options={[{ value: 'auto', label: aiInfo ? 'AI + evidence' : 'Auto' }, { value: 'index', label: 'Index only' }]} />
          <IconButton icon={PanelRightClose} label="Toggle evidence panel" className="hidden xl:inline-grid" onClick={() => setShowSources((s) => !s)} />
        </div>

        <div className="flex-1 overflow-auto px-5 py-5 space-y-5">
          {loading && <Spinner label="Loading conversation…" />}
          {!loading && messages.length === 0 && (
            <div className="max-w-2xl mx-auto text-center pt-8">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-accent/15 text-accent-2 grid place-items-center"><Sparkles size={22} /></div>
              <h2 className="text-xl font-semibold mt-3">Ask anything about {repo?.name}</h2>
              <p className="text-fg-3 text-sm mt-1.5">Answers are built from code retrieved from the index. Every claim cites its source, and each answer is automatically checked against the code.</p>
              <div className="flex flex-wrap justify-center gap-2 mt-6">
                {PROMPTS.map((p) => (
                  <button key={p} onClick={() => send(p)} className="text-[13px] px-3 py-1.5 rounded-full border border-line bg-panel text-fg-2 hover:border-accent hover:text-fg transition">{p}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[80%] bg-accent text-white px-4 py-2.5 rounded-2xl rounded-br-sm whitespace-pre-wrap break-words">{m.content}</div>
              </div>
            ) : (
              <AssistantMessage key={m.id} m={m} toast={toast} activeCite={cite} onCite={(s) => { setCite({ ...s, answerId: m.id }); setShowSources(true); }} />
            ),
          )}
          {sending && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-lg bg-panel-2 grid place-items-center"><Spinner /></div>
              <div className="card px-4 py-3 text-sm text-fg-2">Retrieving code from the index{aiInfo && engine !== 'index' ? ` and asking ${aiInfo.model}` : ''}…</div>
            </div>
          )}
          <div ref={end} />
        </div>

        {messages.length > 0 && (
          <div className="flex gap-2 px-5 pt-1 overflow-x-auto">
            {PROMPTS.slice(0, 6).map((p) => (
              <button key={p} disabled={sending} onClick={() => send(p)} className="text-[12px] px-2.5 py-1 rounded-full border border-line bg-panel text-fg-3 hover:text-fg hover:border-accent whitespace-nowrap">{p}</button>
            ))}
          </div>
        )}
        <form className="flex gap-2 p-4 pt-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder="Ask about a function, flow, module or bug…"
            className="input resize-none py-2.5 min-h-[44px] max-h-40"
            maxLength={2000}
            aria-label="Ask a question about the code"
          />
          <Button type="submit" variant="primary" icon={Send} loading={sending} disabled={!input.trim()} className="self-end h-[44px]">Ask</Button>
        </form>
      </section>

      {/* evidence */}
      {showSources && (
        <aside className="hidden xl:flex flex-col border-l border-line bg-ink-2 min-h-0">
          <SourcePanel repoId={repo?.id} citation={cite} onClose={() => setCite(null)} />
        </aside>
      )}
    </div>
  );
}
