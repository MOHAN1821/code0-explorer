import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Sparkles, ShieldCheck, GitBranch, FileSearch } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/app.jsx';
import { Button } from '../components/ui.jsx';

export default function Login() {
  const { user, signIn, toast } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const loc = useLocation();
  if (user) return <Navigate to={loc.state?.from || '/dashboard'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy('form');
    setError(null);
    try {
      const r = mode === 'login' ? await api.login(form) : await api.register(form);
      await signIn(r);
      toast(mode === 'login' ? `Welcome back, ${r.user.name}` : 'Account created', 'success');
      navigate(loc.state?.from || '/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const demo = async () => {
    setBusy('demo');
    try {
      await signIn(await api.demo());
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="min-h-full grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between p-12 bg-gradient-to-br from-[#16122b] via-ink-2 to-ink border-r border-line">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent to-[#4f8cff] grid place-items-center font-extrabold">C0</div>
          <div className="font-bold text-lg">Code0 Explorer</div>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-bold tracking-tight leading-tight">Understand any codebase.<br />Trust every answer.</h1>
          <p className="text-fg-2 mt-4">Index a local folder or GitHub repository, explore its structure and call graph, and ask questions answered from the real code, with every claim cited and verified.</p>
          <ul className="mt-8 space-y-3 text-fg-2">
            {[[FileSearch, 'Real repository scanning: symbols, imports, routes, dependencies'], [Sparkles, 'AI answers grounded in retrieved code, with numbered sources'], [ShieldCheck, 'Trust Probe verifies explanations against the index'], [GitBranch, 'Import public or private GitHub repositories']].map(([Icon, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-lg bg-accent/15 text-accent-2 grid place-items-center"><Icon size={16} /></span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="text-xs text-fg-3">Frigga Cloud · Code0 product prototype</div>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold">{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>
          <p className="text-fg-3 mt-1 text-sm">{mode === 'login' ? 'Welcome back to Code0 Explorer.' : 'Your repositories, chats and settings are private to your account.'}</p>
          <form onSubmit={submit} className="mt-6 space-y-3.5">
            {mode === 'register' && (
              <div>
                <label className="label" htmlFor="name">Name</label>
                <input id="name" className="input" value={form.name} onChange={set('name')} placeholder="Your name" autoComplete="name" />
              </div>
            )}
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" required className="input" value={form.email} onChange={set('email')} placeholder="you@company.com" autoComplete="email" />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input id="password" type="password" required minLength={mode === 'register' ? 8 : undefined} className="input" value={form.password} onChange={set('password')} placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </div>
            {error && <div className="text-sm text-bad bg-bad/10 border border-bad/30 rounded-lg px-3 py-2">{error}</div>}
            <Button type="submit" variant="primary" className="w-full" loading={busy === 'form'}>
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
          <div className="flex items-center gap-3 my-5 text-xs text-fg-3">
            <div className="h-px bg-line flex-1" /> or <div className="h-px bg-line flex-1" />
          </div>
          <Button className="w-full" onClick={demo} loading={busy === 'demo'} icon={Sparkles}>
            Continue with a demo workspace
          </Button>
          <p className="text-sm text-fg-3 mt-6 text-center">
            {mode === 'login' ? 'New to Code0 Explorer?' : 'Already have an account?'}{' '}
            <button className="text-accent-2 hover:underline font-medium" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
