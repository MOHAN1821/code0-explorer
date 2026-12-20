import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './lib/app.jsx';
import Layout from './components/Layout.jsx';
import { Spinner, Toaster } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Repositories from './pages/Repositories.jsx';

const RepositoryDetail = lazy(() => import('./pages/RepositoryDetail.jsx'));
const Chat = lazy(() => import('./pages/Chat.jsx'));
const Explorer = lazy(() => import('./pages/Explorer.jsx'));
const TrustProbe = lazy(() => import('./pages/TrustProbe.jsx'));
const Metrics = lazy(() => import('./pages/Metrics.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

function RequireAuth({ children }) {
  const { user, booting } = useApp();
  const loc = useLocation();
  if (booting) return <div className="h-full grid place-items-center"><Spinner label="Loading Code0 Explorer…" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

export default function App() {
  const { toasts } = useApp();
  return (
    <>
      <Suspense fallback={<div className="p-8"><Spinner label="Loading…" /></div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/repositories" element={<Repositories />} />
            <Route path="/repositories/:id" element={<RepositoryDetail />} />
            <Route path="/ask" element={<Chat />} />
            <Route path="/ask/:conversationId" element={<Chat />} />
            <Route path="/explorer" element={<Explorer />} />
            <Route path="/trust" element={<TrustProbe />} />
            <Route path="/metrics" element={<Metrics />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toaster toasts={toasts} />
    </>
  );
}
