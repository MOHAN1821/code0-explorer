import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { CLIENT_DIST, config } from './config.js';
import { createServices } from './services.js';
import { authRoutes, requireAuth } from './routes/auth.js';
import { repoRoutes } from './routes/repos.js';
import { chatRoutes } from './routes/chat.js';
import { trustRoutes } from './routes/trust.js';
import { insightRoutes } from './routes/insights.js';

export function createApp(store, { vite = null } = {}) {
  const app = express();
  const svc = createServices(store);
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, storage: store.kind, version: '1.0.0', serverAi: config.ai.provider !== 'none' }));
  app.use('/api/auth', authRoutes(svc));

  const api = express.Router();
  api.use(requireAuth(svc));
  api.use(repoRoutes(svc));
  api.use(chatRoutes(svc));
  api.use(trustRoutes(svc));
  api.use(insightRoutes(svc));
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: `Unknown API route: ${req.method} ${req.originalUrl}` }));

  if (vite) app.use(vite.middlewares);
  else if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
  } else {
    app.get('/', (req, res) => res.type('text').send('Frontend not built. Run `npm run dev` or `npm start` from the project root.'));
  }

  app.use((err, req, res, next) => {
    console.error('[error]', err);
    res.status(err.status || 500).json({ error: err.message || 'Internal error' });
  });
  return { app, svc };
}
