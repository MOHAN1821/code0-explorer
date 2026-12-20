import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

// Absolute config path so Tailwind works whether Vite runs standalone or inside the API server (npm run dev).
export default { plugins: { tailwindcss: { config: path.join(dir, 'tailwind.config.js') }, autoprefixer: {} } };
