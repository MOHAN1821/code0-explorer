import path from 'node:path';
import { config, DATA_DIR, CLIENT_DIR } from './config.js';
import { createStore } from './store.js';
import { createApp } from './app.js';

const store = await createStore({ mongoUri: config.mongoUri, useMongo: config.useMongo, dataFile: path.join(DATA_DIR, 'store.json') });

// `npm run dev`: serve the React app through Vite on the same port, with hot reload.
let vite = null;
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: CLIENT_DIR, configFile: path.join(CLIENT_DIR, 'vite.config.js'), server: { middlewareMode: true }, appType: 'spa' });
}

const { app } = createApp(store, { vite });
const server = app.listen(config.port, () => {
  console.log(`\n  Code0 Explorer → http://localhost:${config.port}`);
  console.log(`  mode: ${vite ? 'development (hot reload)' : 'production build'} · storage: ${store.kind} · AI: ${config.ai.provider !== 'none' ? `${config.ai.provider} (server default)` : 'configure in Settings'}\n`);
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n  Port ${config.port} is already in use. Stop the other app or set PORT in server/.env\n`);
  else console.error(e);
  process.exit(1);
});

const shutdown = async () => {
  store.flush?.();
  await vite?.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Keep the server alive if a background job throws outside its own try/catch
process.on('unhandledRejection', (e) => console.error('[unhandled rejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaught exception]', e));
