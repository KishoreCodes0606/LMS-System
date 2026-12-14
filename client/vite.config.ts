import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  // Follow the API port from the environment so a busy 4000 cannot send requests
  // to another program. Set API_PORT (or API_URL) in client/.env.
  const target = env.API_URL ?? `http://127.0.0.1:${env.API_PORT || '4000'}`;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
        },
      },
    },
  };
});
