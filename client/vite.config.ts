import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// The app is served by the Au Village server (server/src/web.ts) from client/dist.
// `npm run dev` proxies the API and the live socket to a server running on :3000.
export default defineConfig({
  plugins: [react()],
  // cssTarget: the restaurant tablets run an old Android browser that does not know
  // newer CSS such as the dvh unit. Targeting old browsers keeps the vh fallbacks
  // in the CSS instead of letting the minifier drop them as "not needed".
  build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false, chunkSizeWarningLimit: 900, cssTarget: ['chrome64', 'safari12'] },
  server: {
    port: 5173,
    proxy: { '/api/live': { target: 'ws://127.0.0.1:3000', ws: true }, '/api': 'http://127.0.0.1:3000' },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
