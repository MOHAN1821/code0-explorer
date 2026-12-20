import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from './api.js';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [repos, setRepos] = useState([]);
  const [activeRepoId, setActiveRepoId] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [health, setHealth] = useState(null);
  const jobWatchers = useRef(new Map());

  const toast = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-4), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3800);
  }, []);

  const logout = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
    setRepos([]);
    setActiveRepoId(null);
  }, []);

  useEffect(() => setUnauthorizedHandler(() => logout()), [logout]);

  const refreshRepos = useCallback(async () => {
    const r = await api.repos();
    setRepos(r.repos);
    setActiveRepoId((cur) => (r.repos.some((x) => x.id === cur) ? cur : r.activeRepoId && r.repos.some((x) => x.id === r.activeRepoId) ? r.activeRepoId : r.repos.find((x) => x.status === 'ready')?.id || r.repos[0]?.id || null));
    return r.repos;
  }, []);

  const signIn = useCallback(async ({ token, user: u }) => {
    tokenStore.set(token);
    setUser(u);
    await refreshRepos();
  }, [refreshRepos]);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth({ ok: false }));
    if (!tokenStore.get()) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then(async (r) => {
        setUser(r.user);
        await refreshRepos();
        const active = await api.jobs(true);
        for (const j of active.jobs) watchJob(j.id);
      })
      .catch(() => tokenStore.set(null))
      .finally(() => setBooting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectRepo = useCallback(async (id) => {
    setActiveRepoId(id);
    if (id) api.activate(id).catch(() => {});
  }, []);

  // Poll a background job until it finishes; keeps the global job list in sync.
  const watchJob = useCallback(
    (jobId, { onDone } = {}) => {
      if (jobWatchers.current.has(jobId)) return;
      const tick = async () => {
        try {
          const { job } = await api.job(jobId);
          setJobs((js) => [job, ...js.filter((j) => j.id !== jobId)].slice(0, 10));
          if (job.status === 'running') {
            jobWatchers.current.set(jobId, setTimeout(tick, 600));
            return;
          }
          jobWatchers.current.delete(jobId);
          await refreshRepos();
          if (job.status === 'done') toast(job.message, 'success');
          else toast(job.error || 'Indexing failed', 'error');
          onDone?.(job);
          setTimeout(() => setJobs((js) => js.filter((j) => j.id !== jobId)), 8000);
        } catch {
          jobWatchers.current.delete(jobId);
        }
      };
      jobWatchers.current.set(jobId, setTimeout(tick, 250));
    },
    [refreshRepos, toast],
  );

  const activeRepo = repos.find((r) => r.id === activeRepoId) || null;

  return (
    <AppCtx.Provider value={{ user, setUser, booting, signIn, logout, repos, refreshRepos, activeRepo, activeRepoId, selectRepo, jobs, watchJob, toast, toasts, health }}>
      {children}
    </AppCtx.Provider>
  );
}
