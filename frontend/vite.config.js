import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Read PORT from backend/.env so the proxy always follows the backend's port. */
function backendPort() {
  try {
    const text = fs.readFileSync(path.resolve(process.cwd(), '../backend/.env'), 'utf8');
    const m = /^\s*PORT\s*=\s*(\d+)\s*$/m.exec(text);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // The browser only talks to /api on the Vite server; Vite forwards it to the backend.
  // Priority: VITE_API_PROXY_TARGET (frontend/.env) → PORT in backend/.env → 5000.
  const target = env.VITE_API_PROXY_TARGET || `http://localhost:${backendPort() || 5000}`;
  console.log(`  ➜  API proxy: /api → ${target}`);
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: true } },
    },
    preview: { port: 5173, proxy: { '/api': { target, changeOrigin: true } } },
  };
});
