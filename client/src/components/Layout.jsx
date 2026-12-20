import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, FolderGit2, MessageSquareText, FileCode2, ShieldCheck, BarChart3, Settings, Database, Menu, X, LogOut, Loader2, ChevronsUpDown } from 'lucide-react';
import { useApp } from '../lib/app.jsx';
import { cx, Progress } from './ui.jsx';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/repositories', label: 'Repositories', icon: FolderGit2 },
  { to: '/ask', label: 'Ask the Code', icon: MessageSquareText },
  { to: '/explorer', label: 'Codebase Explorer', icon: FileCode2 },
  { to: '/trust', label: 'Trust Probe', icon: ShieldCheck },
  { to: '/metrics', label: 'Metrics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout() {
  const { user, logout, repos, activeRepoId, selectRepo, jobs, health } = useApp();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);
  const running = jobs.filter((j) => j.status === 'running');

  return (
    <div className="h-full lg:grid lg:grid-cols-[248px_1fr]">
      <aside className={cx('fixed lg:static inset-y-0 left-0 z-40 w-[248px] bg-ink-2 border-r border-line flex flex-col gap-5 px-3 py-4 transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex items-center gap-2.5 px-2">
          <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-accent to-[#4f8cff] grid place-items-center font-extrabold text-[13px] tracking-tight">C0</div>
          <div className="flex-1">
            <div className="font-bold leading-tight">Code0</div>
            <div className="text-xs text-fg-3">Codebase Explorer</div>
          </div>
          <button className="lg:hidden text-fg-2" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="px-1">
          <label htmlFor="active-repo" className="block text-[10.5px] uppercase tracking-wider text-fg-3 mb-1.5 px-1">Active repository</label>
          <div className="relative">
            <select
              id="active-repo"
              value={activeRepoId || ''}
              onChange={(e) => selectRepo(e.target.value)}
              disabled={!repos.length}
              className="input appearance-none pr-8 py-2 font-medium"
            >
              {!repos.length && <option value="">No repositories yet</option>}
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.status !== 'ready' ? ` (${r.status})` : ''}
                </option>
              ))}
            </select>
            <ChevronsUpDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-3 pointer-events-none" />
          </div>
        </div>

        <nav className="flex flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => cx('flex items-center gap-2.5 px-3 py-2 rounded-lg font-medium transition', isActive ? 'bg-accent/15 text-white [&>svg]:text-accent-2' : 'text-fg-2 hover:bg-panel hover:text-fg')}>
              <Icon size={17} />
              {label}
            </NavLink>
          ))}
        </nav>

        {running.length > 0 && (
          <div className="mx-1 card p-3 space-y-2">
            {running.slice(0, 2).map((j) => (
              <div key={j.id}>
                <div className="flex items-center gap-1.5 text-xs font-medium">
                  <Loader2 size={12} className="animate-spin text-accent-2" />
                  <span className="truncate">{j.label}</span>
                </div>
                <div className="text-[11px] text-fg-3 truncate my-1">{j.message}</div>
                <Progress value={j.progress} />
              </div>
            ))}
          </div>
        )}

        <div className="mt-auto space-y-2 px-1">
          <div className="inline-flex items-center gap-1.5 text-xs text-fg-2 bg-panel border border-line rounded-full px-2.5 py-1" title="Where data is stored">
            <Database size={12} />
            {health ? (health.ok ? health.storage : 'API offline') : 'Connecting…'}
          </div>
          <div className="flex items-center gap-2 p-2 rounded-lg bg-panel border border-line">
            <div className="w-8 h-8 rounded-full bg-accent/20 text-accent-2 grid place-items-center text-sm font-bold">{(user?.name || '?')[0].toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{user?.name}</div>
              <div className="text-[11px] text-fg-3 truncate">{user?.email}</div>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="text-fg-3 hover:text-bad p-1"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={() => setOpen(false)} />}

      <main className="h-full min-w-0 flex flex-col overflow-hidden">
        <header className="lg:hidden flex items-center gap-3 px-4 py-3 border-b border-line bg-ink-2">
          <button onClick={() => setOpen(true)} aria-label="Open menu" className="text-fg-2">
            <Menu size={20} />
          </button>
          <span className="font-semibold">Code0 Explorer</span>
        </header>
        <div className="flex-1 min-h-0 overflow-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
