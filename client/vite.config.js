import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// The app is served by the Au Village server (server/src/web.ts) from client/dist.
// `npm run dev` proxies the API and the live socket to a server running on :3000.
export default defineConfig({
    plugins: [react()],
    build: { outDir: 'dist', assetsDir: 'assets', sourcemap: false, chunkSizeWarningLimit: 900 },
    server: {
        port: 5173,
        proxy: { '/api/live': { target: 'ws://127.0.0.1:3000', ws: true }, '/api': 'http://127.0.0.1:3000' },
    },
    test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
