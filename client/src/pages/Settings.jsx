import { useEffect, useState } from 'react';
import { Bot, User, KeyRound, CheckCircle2, Plug, Trash2, Save, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { Button, Card, CardHeader, PageHeader, Spinner, Badge, Github } from '../components/ui.jsx';

export default function Settings() {
  const { user, setUser, toast } = useApp();
  const [s, setS] = useState(null);
  const [ai, setAi] = useState({ provider: 'none', baseUrl: '', model: '', apiKey: '' });
  const [ghToken, setGhToken] = useState('');
  const [busy, setBusy] = useState(null);
  const [name, setName] = useState(user?.name || '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [aiTest, setAiTest] = useState(null);

  const load = () =>
    api.settings().then((r) => {
      setS(r);
      setAi({ provider: r.ai.provider, baseUrl: r.ai.baseUrl, model: r.ai.model, apiKey: '' });
    });
  useEffect(() => {
    load().catch((e) => toast(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async (key, fn, ok) => {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast(typeof ok === 'function' ? ok(r) : ok, 'success');
      return r;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  if (!s) return <div className="p-8"><Spinner label="Loading settings…" /></div>;
  const preset = s.presets[ai.provider];

  return (
    <div className="p-6 lg:p-8 max-w-4xl">
      <PageHeader title="Settings" subtitle="AI provider, GitHub connection and your account. API keys are encrypted at rest and never sent back to the browser." />

      <Card className="mb-5">
        <CardHeader title="AI provider" subtitle="Used by Ask the Code, Explain and AI probes. Without one, answers come from the built-in index engine." icon={Bot}
          actions={s.effectiveAi ? <Badge tone="ok"><CheckCircle2 size={11} /> Active: {s.effectiveAi.model}</Badge> : <Badge>Index engine only</Badge>} />
        <div className="px-5 pb-5 space-y-4">
          {s.serverDefaults.ai && <div className="text-[13px] flex gap-2 rounded-lg border border-line bg-ink-2 px-3 py-2 text-fg-2"><Info size={14} className="mt-0.5 shrink-0" />The server has a default provider ({s.serverDefaults.ai.provider} · {s.serverDefaults.ai.model}) from its .env file. Settings saved here override it for your account.</div>}
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="provider">Provider</label>
              <select id="provider" className="input" value={ai.provider} onChange={(e) => setAi({ ...ai, provider: e.target.value, baseUrl: '', model: '' })}>
                <option value="none">None (index engine only)</option>
                {Object.entries(s.presets).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select>
            </div>
            {ai.provider !== 'none' && (
              <div>
                <label className="label" htmlFor="model">Model</label>
                <input id="model" className="input font-mono text-[13px]" value={ai.model} onChange={(e) => setAi({ ...ai, model: e.target.value })} placeholder={preset?.model || 'model name'} />
              </div>
            )}
          </div>
          {ai.provider !== 'none' && (
            <>
              <div>
                <label className="label" htmlFor="baseUrl">Base URL {preset?.baseUrl && <span className="text-fg-3 font-normal">(optional, default {preset.baseUrl})</span>}</label>
                <input id="baseUrl" className="input font-mono text-[13px]" value={ai.baseUrl} onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })} placeholder={preset?.baseUrl || 'https://your-endpoint/v1'} />
              </div>
              {!preset?.noKey && (
                <div>
                  <label className="label" htmlFor="apiKey">API key {s.ai.hasKey && s.ai.provider === ai.provider && <span className="text-ok font-normal">· saved ({s.ai.keyPreview}). Leave blank to keep it</span>}</label>
                  <div className="flex gap-2">
                    <input id="apiKey" type="password" autoComplete="off" className="input font-mono text-[13px]" value={ai.apiKey} onChange={(e) => setAi({ ...ai, apiKey: e.target.value })} placeholder={s.ai.hasKey ? '••••••••••••' : 'sk-…'} />
                    {s.ai.hasKey && <Button variant="danger" icon={Trash2} loading={busy === 'rmkey'} onClick={() => act('rmkey', async () => { await api.saveSettings({ ai: { apiKey: null } }); await load(); }, 'API key removed')}>Remove</Button>}
                  </div>
                </div>
              )}
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={Save} loading={busy === 'ai'} onClick={() => act('ai', async () => { await api.saveSettings({ ai: { provider: ai.provider, baseUrl: ai.baseUrl, model: ai.model, apiKey: ai.apiKey || undefined } }); setAi((a) => ({ ...a, apiKey: '' })); setAiTest(null); await load(); }, 'AI settings saved')}>Save</Button>
            <Button icon={Plug} loading={busy === 'testai'} disabled={!s.effectiveAi} onClick={async () => setAiTest(await act('testai', api.testAi, (r) => `Connected to ${r.model} in ${r.latencyMs} ms`))}>Test connection</Button>
            {aiTest && <span className="text-xs text-ok">Reply “{aiTest.reply}” in {aiTest.latencyMs} ms</span>}
          </div>
          <p className="text-xs text-fg-3">Works with OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, a local Ollama or LM Studio server, or any OpenAI-compatible endpoint. Answers always include the retrieved code as numbered sources and are verified after generation.</p>
        </div>
      </Card>

      <Card className="mb-5">
        <CardHeader title="GitHub connection" subtitle="Public repositories work without a token. A token is needed for private repositories and raises the API rate limit." icon={Github}
          actions={s.github.hasToken ? <Badge tone="ok"><CheckCircle2 size={11} /> {s.github.login ? `@${s.github.login}` : 'Token saved'}</Badge> : s.serverDefaults.github ? <Badge>Server token</Badge> : <Badge>Not connected</Badge>} />
        <div className="px-5 pb-5 space-y-3">
          <label className="label" htmlFor="ghtoken">Personal access token {s.github.hasToken && <span className="text-ok font-normal">· saved ({s.github.tokenPreview})</span>}</label>
          <div className="flex gap-2">
            <input id="ghtoken" type="password" autoComplete="off" className="input font-mono text-[13px]" value={ghToken} onChange={(e) => setGhToken(e.target.value)} placeholder="github_pat_… or ghp_…" />
            <Button variant="primary" icon={KeyRound} disabled={!ghToken.trim()} loading={busy === 'gh'} onClick={() => act('gh', async () => { await api.saveSettings({ github: { token: ghToken } }); setGhToken(''); await load(); }, 'GitHub token saved')}>Save</Button>
          </div>
          <div className="flex gap-2">
            <Button icon={Plug} disabled={!s.github.hasToken && !s.serverDefaults.github} loading={busy === 'testgh'} onClick={() => act('testgh', async () => { const r = await api.testGithub(); await load(); return r; }, (r) => `Connected as @${r.login}`)}>Test connection</Button>
            {s.github.hasToken && <Button variant="danger" icon={Trash2} loading={busy === 'rmgh'} onClick={() => act('rmgh', async () => { await api.saveSettings({ github: { token: null } }); await load(); }, 'GitHub token removed')}>Disconnect</Button>}
          </div>
          <p className="text-xs text-fg-3">Create a fine-grained token at github.com → Settings → Developer settings → Personal access tokens, with read-only “Contents” access to the repositories you want to import.</p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Account" subtitle={user?.email} icon={User} />
        <div className="px-5 pb-5 grid md:grid-cols-2 gap-6">
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); act('name', async () => { const r = await api.updateMe({ name }); setUser(r.user); }, 'Profile updated'); }}>
            <label className="label" htmlFor="pname">Display name</label>
            <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" size="sm" loading={busy === 'name'}>Save name</Button>
          </form>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); act('pw', async () => { await api.changePassword(pw); setPw({ current: '', next: '' }); }, 'Password changed'); }}>
            <label className="label">Change password</label>
            {!user?.demo && <input type="password" className="input" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" aria-label="Current password" />}
            <input type="password" className="input" placeholder="New password (8+ characters)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" aria-label="New password" />
            <Button type="submit" size="sm" loading={busy === 'pw'} disabled={pw.next.length < 8}>Update password</Button>
          </form>
        </div>
      </Card>
    </div>
  );
}
